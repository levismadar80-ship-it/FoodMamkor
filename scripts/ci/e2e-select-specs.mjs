#!/usr/bin/env node
/**
 * Module:   e2e-select-specs
 * Purpose:  On a PR, pick the Playwright specs related to the files it
 *           changes, so a PR runs those and the full suite runs once on
 *           staging (MEH-4467, Sapir 15/12 «smart tests only»). Anything it
 *           cannot map runs the full suite.
 * Touches:  reads git (the diff and the base copy of the message files) and a
 *           route map that the full staging / nightly run recorded
 *           (frontend/e2e/flows/_route-map.ts). Writes nothing but its output.
 * Does NOT: decide whether E2E runs at all (e2e.yml's paths filter does), or
 *           run anything. A spec that only a staging run would catch is caught
 *           there: staging still runs everything, and rule 41 stops merges
 *           while it is red.
 * Related:  docs/ci/e2e-smart-select.patch.md (how e2e.yml calls it) ·
 *           scripts/test_related.py (the same idea for vitest/pytest) ·
 *           scripts/ci/__tests__/e2e-select-specs.test.mjs
 * History:  MEH-4467 (creation).
 *
 * How a changed file maps to specs:
 *   frontend source → every page whose import closure reaches it → the specs
 *     whose recorded (or written) paths resolve to that page.
 *   frontend/messages/*.json → the changed keys → files that name the key or a
 *     namespace of it → as above.
 *   frontend/e2e → the spec itself, or every spec that imports the helper.
 *   unit tests, docs → nothing.
 *   backend, config, the root layout, middleware, a key or file nobody reaches
 *     → the full suite, with the reason printed.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const SRC_EXT = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"];
const RESOLVE_EXT = [...SRC_EXT, ".json", ".css"];
const SRC_DIRS = ["app", "components", "hooks", "lib", "i18n", "types", "data"];
const ENTRY_RE = /\/(page|layout|template|loading|error|not-found|default|route)\.(jsx?|tsx?)$/;
/** Over this share of all specs, the selection is not worth it: run them all. */
export const FULL_SHARE = 0.5;
/** Changes that reach every page or the build itself. */
export const GLOBAL_FILES = [
  /^frontend\/app\/\[locale\]\/(layout|template|error|not-found|loading)\.(jsx?|tsx?)$/,
  /^frontend\/app\/(global-error|global-not-found|layout|globals)\./,
  /^frontend\/(middleware|instrumentation|instrumentation-client|next\.config|tailwind\.config|postcss\.config|sentry\.[a-z]+\.config|theme-colors)\.[cm]?js$/,
  /^frontend\/(package(-lock)?\.json|jsconfig\.json|tsconfig[^/]*\.json|vercel\.json|tailwind\.tokens\.json|theme-dark\.tokens\.json)$/,
  /^frontend\/playwright\.config\.ts$/,
  /^frontend\/e2e\/(global-setup|auth-fixture|token-freshness|login-retry|webkit-tls|tls-proxy)\.ts$/,
  /^frontend\/e2e\/(webkit-core\.txt|golden-selection\.ts)$/,
  /^frontend\/public\//,
];
/** Files outside frontend/ and backend/ that the E2E job itself runs or
 * builds from: a change to one runs the full suite. Any other file outside
 * those two folders does not start the suite on its own (the workflow's paths
 * filter), so it is not counted here. */
const ROOT_FULL = [/^public\//, /^package(-lock)?\.json$/, /^scripts\/e2e\//, /^scripts\/ci\/e2e-select-specs\.mjs$/, /^\.github\/workflows\/e2e\.yml$/];
/** A Next route handler (route.js) answers requests a spec makes with its
 * `request` fixture, which the recorder cannot see. */
const ROUTE_HANDLER = /\/route\.(jsx?|tsx?)$/;

const isUnitTest = (f) => /^frontend\/__tests__\//.test(f) || (/\.test\.[cm]?[jt]sx?$/.test(f) && !f.startsWith("frontend/e2e/"));
const isSpec = (f) => /\.spec\.ts$/.test(f);
const isCiSpec = (f) => /^frontend\/e2e\/(flows|visual)\/.*\.spec\.ts$/.test(f);

// ── file walking and the import graph ─────────────────────────────────────

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** The frontend source files under SRC_DIRS, repo-relative. */
export function sourceFiles(repo) {
  return SRC_DIRS.flatMap((d) => walk(path.join(repo, "frontend", d)))
    .map((p) => path.relative(repo, p).split(path.sep).join("/"))
    .filter((f) => SRC_EXT.some((e) => f.endsWith(e)));
}

const IMPORT_RES = [
  /\bimport\s+(?:[^'"`;]*?\sfrom\s*)?["']([^"']+)["']/g,
  /\bexport\s+[^'"`;]*?\sfrom\s*["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
];

export function importsOf(text) {
  const out = new Set();
  for (const re of IMPORT_RES) for (const m of text.matchAll(re)) out.add(m[1]);
  return [...out];
}

function resolveImport(fromAbs, spec, frontAbs) {
  let base;
  if (spec.startsWith("@/")) base = path.join(frontAbs, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromAbs), spec);
  else return null;
  const tries = [base, ...RESOLVE_EXT.map((e) => base + e), ...RESOLVE_EXT.map((e) => path.join(base, "index" + e))];
  return tries.find((t) => existsSync(t) && statSync(t).isFile()) || null;
}

/** Reverse import graph over files (repo-relative): file -> files that import it. */
export function reverseGraph(repo, files) {
  const frontAbs = path.join(repo, "frontend");
  const rev = new Map();
  for (const rel of files) {
    if (!SRC_EXT.some((e) => rel.endsWith(e))) continue;
    const abs = path.join(repo, rel);
    for (const spec of importsOf(readFileSync(abs, "utf8"))) {
      const hit = resolveImport(abs, spec, frontAbs);
      if (!hit) continue;
      const dep = path.relative(repo, hit).split(path.sep).join("/");
      if (!rev.has(dep)) rev.set(dep, new Set());
      rev.get(dep).add(rel);
    }
  }
  return rev;
}

/** A file and everything that imports it, directly or through others. */
export function closure(start, rev) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    for (const parent of rev.get(queue.pop()) || []) {
      if (!seen.has(parent)) {
        seen.add(parent);
        queue.push(parent);
      }
    }
  }
  return seen;
}

// ── routes ───────────────────────────────────────────────────────────────

/** The URL segments of an app/ directory: groups dropped, [locale] marked. */
export function routeSegments(dirRel) {
  const parts = dirRel.replace(/^frontend\/app\/?/, "").split("/").filter(Boolean);
  return parts.filter((p) => !/^\(.*\)$/.test(p) && !p.startsWith("@"));
}

/** Score a URL path against an app/ page directory, or -1. Higher = Next picks it first. */
export function matchScore(segs, urlParts) {
  const s = segs[0] === "[locale]" ? segs.slice(1) : segs;
  let u = urlParts;
  if (segs[0] === "[locale]" && (u[0] === "he" || u[0] === "en")) u = u.slice(1);
  let score = 0;
  for (let i = 0; i < s.length; i += 1) {
    const seg = s[i];
    if (/^\[\[\.\.\..+\]\]$/.test(seg)) return score * 4;
    if (/^\[\.\.\..+\]$/.test(seg)) return u.length > i ? score * 4 + 1 : -1;
    if (i >= u.length) return -1;
    if (/^\[.+\]$/.test(seg)) score = score * 4 + 2;
    else if (seg === decodeURIComponent(u[i])) score = score * 4 + 3;
    else return -1;
  }
  return u.length === s.length ? score : -1;
}

/** For each URL path, the app/ directory chain Next renders for it (page dir and its ancestors). */
export function resolvePathToDirs(urlPath, pageDirs) {
  const parts = urlPath.split("/").filter(Boolean);
  let best = null;
  let bestScore = -1;
  for (const dir of pageDirs) {
    const sc = matchScore(routeSegments(dir), parts);
    if (sc > bestScore || (sc === bestScore && best && dir.length > best.length)) {
      best = dir;
      bestScore = sc;
    }
  }
  if (!best) return [];
  const chain = [];
  for (let d = best; d.startsWith("frontend/app"); d = path.posix.dirname(d)) chain.push(d);
  return chain;
}

// ── route map and spec literals ──────────────────────────────────────────

export function readRouteMap(text) {
  const bySpec = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!row.spec || !row.path || row.kind === "api") continue;
    if (!bySpec.has(row.spec)) bySpec.set(row.spec, new Set());
    bySpec.get(row.spec).add(row.path);
  }
  return bySpec;
}

/** Route literals written in a spec ("/he/map", `/producer/${id}`), for contexts the recorder cannot see. */
export function literalPaths(text) {
  const out = new Set();
  for (const m of text.matchAll(/["'`](\/(?:(?:[A-Za-z0-9_\-.%]+|\$\{[^}`]*\})(?:\/(?:[A-Za-z0-9_\-.%]+|\$\{[^}`]*\}))*\/?)?)(?=[?#"'`])/g)) {
    const p = m[1].replace(/\$\{[^}`]*\}/g, "x").replace(/\/$/, "");
    if (/^\/(api|_next)\b/.test(p) || /\.[a-z0-9]{2,5}$/i.test(p)) continue;
    out.add(p || "/");
  }
  return out;
}

// ── message keys ─────────────────────────────────────────────────────────

export function flatten(obj, prefix = "", out = new Map()) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out.set(key, JSON.stringify(v));
  }
  return out;
}

export function changedKeys(oldText, newText) {
  const a = flatten(oldText ? JSON.parse(oldText) : {});
  const b = flatten(newText ? JSON.parse(newText) : {});
  const keys = new Set();
  for (const [k, v] of b) if (a.get(k) !== v) keys.add(k);
  for (const k of a.keys()) if (!b.has(k)) keys.add(k);
  return [...keys];
}

/** Dotted literals a file names, and the static head of `ns.${x}` templates. */
export function keyLiterals(text) {
  const out = new Set();
  for (const m of text.matchAll(/["'`]([A-Za-z_][\w-]*(?:\.[\w-]+)*)["'`]/g)) out.add(m[1]);
  for (const m of text.matchAll(/`([A-Za-z_][\w-]*(?:\.[\w-]+)*)\.\$\{/g)) out.add(m[1]);
  return out;
}

/** True when a file that names `lits` shows the message `key`, or a namespace of it. */
export const keyHit = (key, lits) => {
  for (let k = key; k; k = k.includes(".") ? k.slice(0, k.lastIndexOf(".")) : "") if (lits.has(k)) return true;
  return false;
};

// ── the selection ────────────────────────────────────────────────────────

/**
 * @param {object} o
 * @param {string} o.repo  repo root
 * @param {string[]} o.changed  repo-relative changed files
 * @param {string|null} o.routeMap  NDJSON text, or null when none was found
 * @param {(f: string) => string|null} o.baseText  a file's text at the PR base
 */
export function select({ repo, changed, routeMap, baseText }) {
  const reasons = [];
  const full = (why) => ({ mode: "full", specs: [], reasons: [...reasons, why] });
  const rootFull = changed.find((f) => ROOT_FULL.some((re) => re.test(f)));
  if (rootFull) return full(`${rootFull}: the E2E job runs or builds from it`);
  const relevant = changed.filter((f) => f.startsWith("frontend/") || f.startsWith("backend/"));
  if (!relevant.length) return { mode: "none", specs: [], reasons: ["no frontend or backend file changed"] };

  const frontFiles = walk(path.join(repo, "frontend"))
    .map((p) => path.relative(repo, p).split(path.sep).join("/"))
    .filter((f) => !f.startsWith("frontend/node_modules/"));
  // The specs CI runs: playwright.config.ts testMatch (e2e/flows, e2e/visual).
  const allSpecs = frontFiles.filter(isCiSpec);
  // Files at the frontend root (middleware, instrumentation, the configs) join
  // the graph, so a library they import is seen to reach every page.
  const rootSrc = frontFiles.filter((f) => /^frontend\/[^/]+$/.test(f) && SRC_EXT.some((e) => f.endsWith(e)));
  const srcFiles = frontFiles.filter((f) => SRC_DIRS.some((d) => f.startsWith(`frontend/${d}/`)) && SRC_EXT.some((e) => f.endsWith(e)));
  const pageDirs = srcFiles.filter((f) => /^frontend\/app\/.*\/page\.(jsx?|tsx?)$/.test(f) || /^frontend\/app\/page\./.test(f)).map((f) => path.posix.dirname(f));

  const picked = new Set();
  // A changed page.* hits only the URLs that render that page; a changed
  // layout, template, error or loading file hits every URL below its folder.
  const pageHit = new Set();
  const dirsHit = new Set();
  let rev = null;
  const graph = () => (rev ||= reverseGraph(repo, [...srcFiles, ...rootSrc, ...frontFiles.filter((f) => f.startsWith("frontend/e2e/") && SRC_EXT.some((e) => f.endsWith(e)))]));

  const reachPages = (file) => {
    const reach = [...closure(file, graph())];
    const global = reach.find((f) => f !== file && GLOBAL_FILES.some((re) => re.test(f)));
    if (global) return `reaches ${global}, which every page or the build goes through`;
    const entries = reach.filter((f) => f.startsWith("frontend/app/") && ENTRY_RE.test(`/${f}`));
    const handler = entries.find((e) => ROUTE_HANDLER.test(e));
    if (handler) return `reaches the route handler ${handler}, which the recorder cannot see`;
    for (const e of entries) {
      if (GLOBAL_FILES.some((re) => re.test(e))) return `reaches ${e}, which every page renders`;
      (/\/page\.[jt]sx?$/.test(e) ? pageHit : dirsHit).add(path.posix.dirname(e));
    }
    return entries.length ? null : "no page imports it";
  };

  for (const f of relevant) {
    if (isUnitTest(f) || /\.md$/.test(f) || /^backend\/tests?\//.test(f)) continue;
    if (f.startsWith("backend/")) return full(`${f}: backend changes run the full suite`);
    const global = GLOBAL_FILES.find((re) => re.test(f));
    if (global) return full(`${f}: reaches every page or the build`);
    const exists = existsSync(path.join(repo, f));
    if (f.startsWith("frontend/e2e/")) {
      if (isSpec(f)) {
        if (exists && isCiSpec(f)) picked.add(f.replace(/^frontend\//, ""));
        reasons.push(`${f}: the spec itself${isCiSpec(f) ? "" : " (not in CI's testMatch)"}`);
        continue;
      }
      if (!exists) return full(`${f}: a deleted e2e helper`);
      // A baseline image, fixture or stylesheet is read by path, not imported.
      if (!SRC_EXT.some((e) => f.endsWith(e))) return full(`${f}: an e2e data file, read by path`);
      const reach = [...closure(f, graph())];
      const global = reach.find((r) => r !== f && GLOBAL_FILES.some((re) => re.test(r)));
      if (global) return full(`${f}: imported by ${global}`);
      const users = reach.filter(isCiSpec);
      if (!users.length) {
        reasons.push(`${f}: no spec that CI runs imports it`);
        continue;
      }
      users.forEach((s) => picked.add(s.replace(/^frontend\//, "")));
      reasons.push(`${f}: imported by ${users.length} spec(s)`);
      continue;
    }
    if (/^frontend\/messages\/[a-z]+\.json$/.test(f)) {
      const keys = changedKeys(baseText(f), exists ? readFileSync(path.join(repo, f), "utf8") : null);
      const lits = new Map(srcFiles.map((s) => [s, keyLiterals(readFileSync(path.join(repo, s), "utf8"))]));
      for (const key of keys) {
        const users = srcFiles.filter((s) => keyHit(key, lits.get(s)));
        if (!users.length) return full(`${f}: key ${key} is named by no source file`);
        for (const u of users) {
          const why = reachPages(u);
          if (why && why !== "no page imports it") return full(`${f}: key ${key} is used by ${u}, which ${why}`);
        }
      }
      reasons.push(`${f}: ${keys.length} changed key(s)`);
      continue;
    }
    if (!exists) return full(`${f}: deleted; its importers are not known any more`);
    if (!SRC_EXT.some((e) => f.endsWith(e)) && !/\.(css|json)$/.test(f)) return full(`${f}: not a source file the graph can follow`);
    if (ROUTE_HANDLER.test(f)) return full(`${f}: a route handler, which the recorder cannot see`);
    const why = reachPages(f);
    if (why) return full(`${f}: ${why}`);
    reasons.push(`${f}: reaches ${pageHit.size} page(s) and ${dirsHit.size} layout folder(s) so far`);
  }

  if (pageHit.size || dirsHit.size) {
    if (!routeMap) return full("no route map from a recent staging run");
    const recorded = readRouteMap(routeMap);
    for (const specRel of allSpecs) {
      const spec = specRel.replace(/^frontend\//, "");
      const paths = new Set([...(recorded.get(spec) || []), ...literalPaths(readFileSync(path.join(repo, specRel), "utf8"))]);
      if (!paths.size) {
        picked.add(spec);
        continue;
      }
      for (const p of paths) {
        const chain = resolvePathToDirs(p, pageDirs);
        if ((chain.length && pageHit.has(chain[0])) || chain.some((d) => dirsHit.has(d))) {
          picked.add(spec);
          break;
        }
      }
    }
  }

  // A spec name goes into a workflow output and a shell argument list: only
  // plain path characters pass (a name with anything else runs everything).
  const odd = [...picked].find((s) => !/^[A-Za-z0-9_./-]+$/.test(s));
  if (odd) return full(`spec name with unexpected characters: ${JSON.stringify(odd)}`);
  const specs = [...picked].filter((s) => existsSync(path.join(repo, "frontend", s))).sort();
  if (!specs.length) return { mode: "none", specs, reasons: [...reasons, "no spec opens a changed page"] };
  if (specs.length >= allSpecs.length * FULL_SHARE) return full(`${specs.length} of ${allSpecs.length} specs selected, over ${FULL_SHARE * 100}%`);
  return { mode: "selected", specs, reasons };
}

export function shardsFor(n) {
  if (n <= 8) return [1];
  if (n <= 24) return [1, 2];
  return [1, 2, 3, 4];
}

// ── CLI ──────────────────────────────────────────────────────────────────

function git(repo, args) {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function main(argv) {
  const opt = { base: "HEAD^1", map: null, files: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--base") opt.base = argv[++i];
    else if (argv[i] === "--map") opt.map = argv[++i];
    else if (argv[i] === "--files") opt.files = argv[++i].split(/[\s,]+/).filter(Boolean);
  }
  const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
  const changed = opt.files || git(repo, ["diff", "--name-only", "--no-renames", "-z", opt.base, "HEAD"]).split("\0").filter(Boolean);
  const routeMap = opt.map && existsSync(opt.map) ? readFileSync(opt.map, "utf8") : null;
  const baseText = (f) => {
    try {
      return git(repo, ["show", `${opt.base}:${f}`]);
    } catch {
      return null;
    }
  };
  const res = select({ repo, changed, routeMap: routeMap && routeMap.trim() ? routeMap : null, baseText });
  const shards = shardsFor(res.specs.length);
  const lines = [`mode=${res.mode}`, `specs=${res.specs.join(" ")}`, `count=${res.specs.length}`, `shards=${JSON.stringify(shards)}`, `shard_total=${shards.length}`];
  console.log(lines.join("\n"));
  for (const r of res.reasons) console.error(`  ${r}`);
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) main(process.argv.slice(2));
