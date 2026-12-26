#!/usr/bin/env node
/**
 * Module:   one_owner_per_job
 * Purpose:  Fail when a second file starts doing a job that one file already
 *           owns, even when the new copy is written in other words: a UI job
 *           (site search, geolocation, scroll lock, …) or a server one (who
 *           writes a group buy's status, what makes a recipe public, …).
 * Touches:  nothing — reads tracked source under frontend/{app,components,lib,hooks}
 *           and backend/app.
 * Does NOT: compare text (clone-ratchet.sh does), compare function names
 *           (duplicate-name-guard.sh does), or check the rendered page
 *           (discoveryChecks in frontend/e2e/_screen-checks.mjs does).
 * Related:  scripts/checks/one-owner-per-job.json (the jobs, owners and the
 *           frozen list of copies), scripts/checks/one-owner-per-job.sh.
 * History:  MEH-4467 (Sapir 15/12: two home search components shipped and no
 *           check caught them); 26/12 the server jobs and `count`.
 *
 * WHY A JOB, NOT A TEXT MATCH
 *   A re-implementation in other words passes a clone check and a name check.
 *   It cannot avoid the platform API or the endpoint the job needs: a second
 *   "near me" must call navigator.geolocation, a second site search must call
 *   /search or push /producers?q=. So each job is keyed on that one signal,
 *   and only its owner (plus the copies frozen in `known`) may carry it.
 *
 * RULES
 *   - A file that matches a job's signal and is neither the owner nor in
 *     `known` fails, with file:line and the owner to use instead.
 *   - `known` only shrinks. A `known` file that no longer matches is printed
 *     as a WARN (remove it), not a failure: the PR that folds a copy should
 *     not need to know about this file, and staging must not go red for a fix.
 *   - A job is looked for only on its owner's side: frontend or backend.
 *   - `count` (on a `known` file) and `ownerCount` cap how many times that file
 *     does it, for a job whose old places may stay but not multiply.
 *   - Escape for one line: `guard-ok: <reason>` on that line or ±1.
 *
 * USAGE
 *   node scripts/checks/lib/one_owner_per_job.mjs [--self-test] [--list]
 */
import { readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const SCAN_DIRS = ["frontend/app", "frontend/components", "frontend/lib", "frontend/hooks"];
const SKIP_RE = /(__pycache__|__tests__|\.test\.|\.spec\.|\/dev\/|\/generated\/|node_modules|\.next)/;
const BACKEND_DIR = "backend/app";
const EXT_RE = /\.(js|jsx|ts|tsx|mjs|py)$/;
const PY_COMMENT_RE = /(^|\s)#.*$/;
const OK_RE = /guard-ok:\s*\S/;
// a doc comment that names the API («Does NOT: call navigator.geolocation») is not the job
const COMMENT_RE = /^\s*(\*|\/\/|\/\*|\{\s*\/\*)/;
const INLINE_COMMENT_RE = /(\{\s*\/\*.*?\*\/\s*\}|\/\*.*?\*\/|(^|[\s;,)])\/\/.*$)/g;

function walk(root, dir, out) {
  let entries;
  try { entries = readdirSync(join(root, dir)); } catch { return out; }
  for (const name of entries) {
    const rel = `${dir}/${name}`;
    if (SKIP_RE.test(rel)) continue;
    const st = statSync(join(root, rel));
    if (st.isDirectory()) walk(root, rel, out);
    else if (EXT_RE.test(name)) out.push(rel);
  }
  return out;
}

/** Is `rel` on the side (frontend or backend) that `job` is about? */
export function appliesTo(job, rel) {
  return (job.owner || "").startsWith("backend/") === rel.startsWith("backend/");
}

/**
 * First line of `text` that does the job keyed on `signal`, or 0. Shared with
 * the ESLint rule frontend/eslint-rules/one-owner.mjs, so the editor warning
 * and this CI guard can never disagree on what counts as a copy.
 * @returns {number} 1-based line, 0 when the text does not do the job
 */
export function firstHitLine(text, signal) {
  return hitLines(text, signal)[0] || 0;
}

/** Every line of `text` that does the job. `python`: comments start with «#». */
function hitLines(text, signal, python = false) {
  const hits = [];
  const re = signal instanceof RegExp ? signal : new RegExp(signal);
  // a trailing «// …» or «{/* … */}» names the API without doing the job
  const lines = text.split("\n").map((l) => {
    if (python) return l.replace(PY_COMMENT_RE, "");
    return COMMENT_RE.test(l) ? "" : l.replace(INLINE_COMMENT_RE, "");
  });
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]) continue;
    // A call or class list that Prettier wraps after «(» or mid-string sits on
    // two or three lines; test the line joined with the next two, and report
    // the line where the match starts.
    const window = [lines[i], lines[i + 1] || "", lines[i + 2] || ""].map((l) => l.trim()).join(" ");
    const m = re.exec(window);
    if (!m || m.index >= lines[i].trim().length) continue;
    const near = [text.split("\n")[i - 1], text.split("\n")[i], text.split("\n")[i + 1]].filter(Boolean).join("\n");
    if (OK_RE.test(near)) continue;
    hits.push(i + 1);
  }
  return hits;
}

/** @returns {{file:string,line:number,count:number}[]} first matching line per file, and how many */
function implementers(root, files, signal) {
  const re = new RegExp(signal);
  const hits = [];
  for (const f of files) {
    const lines = hitLines(readFileSync(join(root, f), "utf8"), re, f.endsWith(".py"));
    if (lines.length) hits.push({ file: f, line: lines[0], count: lines.length });
  }
  return hits;
}

/** Is `rel` (repo-relative, forward slashes) a file the guard scans? */
export function isScanned(rel) {
  return SCAN_DIRS.some((d) => rel.startsWith(`${d}/`)) && !SKIP_RE.test(rel) && EXT_RE.test(rel);
}

export function check(root, registry) {
  const files = [...SCAN_DIRS, BACKEND_DIR].flatMap((d) => walk(root, d, []));
  const errors = [];
  const warns = [];
  const report = [];
  for (const job of registry.jobs) {
    const hits = implementers(root, files.filter((f) => appliesTo(job, f)), job.signal);
    const allowed = new Set([job.owner, ...(job.known || []).map((k) => k.file)].filter(Boolean));
    const found = new Set(hits.map((h) => h.file));
    const caps = new Map((job.known || []).map((k) => [k.file, k.count]));
    if (job.owner) caps.set(job.owner, job.ownerCount);
    for (const h of hits) {
      const cap = caps.get(h.file);
      if (cap !== undefined && h.count > cap) errors.push(`${h.file}: does the job "${job.id}" (${job.what}) ${h.count} times, and ${cap} are allowed. ${job.instead || `Use ${job.owner} instead`}.`);
      if (allowed.has(h.file)) continue;
      errors.push(`${h.file}:${h.line}: does the job "${job.id}" (${job.what}) itself. ` +
        `Use ${job.owner || "the shared one"} instead${job.known?.length ? `; ${job.known.length} older cop${job.known.length === 1 ? "y is" : "ies are"} frozen in one-owner-per-job.json and only shrink` : ""}.`);
    }
    for (const k of job.known || []) {
      if (!found.has(k.file)) warns.push(`one-owner-per-job.json: "${job.id}" lists ${k.file} as a copy, but it no longer does the job. Remove it from "known".`);
    }
    // An owner that no longer matches means the signal no longer names the
    // job, so every copy of it would pass unseen: that is a red, not a note.
    if (job.owner && !found.has(job.owner)) errors.push(`one-owner-per-job.json: "${job.id}" owner ${job.owner} no longer matches its signal, so the job is unguarded. Fix the signal (or the owner) in one-owner-per-job.json.`);
    report.push(`${job.id}: ${hits.length} file(s) — owner ${job.owner || "none yet"}, ${(job.known || []).length} frozen cop(ies)`);
  }
  return { errors, warns, report, scanned: files.length };
}

function selfTest() {
  const root = mkdtempSync(join(tmpdir(), "oopj-"));
  const put = (p, s) => { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), s); };
  try {
    put("frontend/lib/locate.js", "navigator.geolocation.getCurrentPosition(cb)\n");
    put("frontend/components/Old.jsx", "x\nnavigator.geolocation.getCurrentPosition(a, b)\n");
    put("frontend/components/New.jsx", "const { geolocation: g } = navigator;\ng.getCurrentPosition(a)\n");
    put("frontend/components/Doc.jsx", " * Does NOT: call navigator.geolocation\n// navigator.geolocation here\n");
    put("frontend/components/Fine.jsx", "// guard-ok: test fixture\nnavigator.geolocation.getCurrentPosition(a)\n");
    put("frontend/components/__tests__/T.test.jsx", "navigator.geolocation.getCurrentPosition(a)\n");
    const reg = { jobs: [{ id: "geo", what: "device location", owner: "frontend/lib/locate.js",
      signal: "navigator\\.geolocation\\b|\\bgeolocation\\b[^=]*\\}\\s*=\\s*(window\\.)?navigator", known: [{ file: "frontend/components/Old.jsx" }, { file: "frontend/components/Gone.jsx" }] }] };
    const r = check(root, reg);
    const want = (c, m) => { if (!c) throw new Error(`self-test: ${m}\n${JSON.stringify(r, null, 1)}`); };
    // control: a new file doing the job in other words (destructured) is found
    want(r.errors.length === 1 && r.errors[0].startsWith("frontend/components/New.jsx:1:"), "new copy not flagged at its line");
    want(!r.errors.some((e) => e.includes("Old.jsx")), "a frozen copy was flagged");
    want(!r.errors.some((e) => e.includes("Fine.jsx")), "guard-ok was ignored");
    want(!r.errors.some((e) => e.includes("Doc.jsx")), "a comment that names the API was counted");
    want(!r.errors.some((e) => e.includes("__tests__")), "a test file was scanned");
    want(r.warns.some((w) => w.includes("Gone.jsx")), "a stale frozen copy was not reported");
    want(!r.errors.some((e) => e.includes("unguarded")), "a matching owner was reported as unguarded");
    // a dead signal (owner no longer matches) is an error, not a warning
    const dead = check(root, { jobs: [{ ...reg.jobs[0], signal: "noSuchApi\\(" }] });
    want(dead.errors.some((e) => e.includes("unguarded")), "an owner that stopped matching was not an error");
    // a call wrapped after «(» is still the job; a trailing comment is not
    const L = (t) => firstHitLine(t, /api\.get\(\s*["'`]\/search/);
    want(L('x\nconst r = api.get(\n  "/search",\n  { q }\n);') === 2, "a call wrapped after ( was missed");
    want(L('const x = 1; // api.get("/search") was removed') === 0, "a trailing // comment was counted");
    want(L('<p>{/* api.get("/search") */}</p>') === 0, "a JSX comment was counted");
    want(L('const u = "https://x.y/z"; api.get("/search")') === 1, "a URL's // ate the line");
    // the server side: only its own files, «#» comments out, and a file's count capped
    put("backend/app/state.py", "def move(gb, to):\n    gb.status = to\n");
    put("backend/app/old.py", "gb.status = 1\ngb.status = 2\n");
    put("backend/app/new.py", "x = 7 // 2\n# gb.status = 3\nif gb.status == 4:\n    gb.status = 5\n");
    put("frontend/lib/other.js", "gb.status = 6;\n");
    const server = (count) => check(root, { jobs: [{ id: "st", what: "status", owner: "backend/app/state.py", signal: "\\bgb\\.status\\s*=(?!=)", known: [{ file: "backend/app/old.py", count }] }] }).errors;
    want(server(2).length === 1 && server(2)[0].startsWith("backend/app/new.py:4:"), `a server copy was not flagged at its line: ${server(2)}`);
    want(server(1).some((e) => e.startsWith("backend/app/old.py: ")), "a frozen file that does the job once more was not flagged");
    // anchored to the real repo: every real job's owner still matches its signal
    const repo = fileURLToPath(new URL("../../..", import.meta.url));
    const realReg = JSON.parse(readFileSync(join(repo, "scripts/checks/one-owner-per-job.json"), "utf8"));
    const real = check(repo, realReg);
    want(real.scanned > 100, `real corpus not scanned (${real.scanned} files)`);
    want(!real.errors.some((e) => e.includes("unguarded")), `a real owner no longer matches: ${real.errors.join("; ")}`);
    console.log("one-owner-per-job --self-test OK.");
  } finally { rmSync(root, { recursive: true, force: true }); }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) { selfTest(); process.exit(0); }
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const registry = JSON.parse(readFileSync(join(root, "scripts/checks/one-owner-per-job.json"), "utf8"));
  const r = check(root, registry);
  if (args.includes("--list")) r.report.forEach((l) => console.log(l));
  r.warns.forEach((w) => console.log(`WARN ${w}`));
  r.errors.forEach((e) => console.log(e));
  console.log(`one-owner-per-job: ${r.scanned} files, ${registry.jobs.length} jobs, ${r.errors.length} new copies.`);
  if (r.scanned < 100) { console.log("one-owner-per-job: scanned under 100 files — wrong root, every result is void."); process.exit(1); }
  process.exit(r.errors.length ? 1 : 0);
}
