#!/usr/bin/env node
/**
 * Module:   failed_read_then_save
 * Purpose:  Fail when a frontend file reads a record and saves it back whole
 *           (GET and PUT or POST on the same address) and swallows a failed read.
 *           The form then opens on blank or default values, and saving it
 *           erases what was stored.
 * Touches:  nothing. Reads frontend/{app,components,lib}.
 * Does NOT: run the screen (frontend/__tests__/NoSaveAfterFailedLoad.test.jsx
 *           does), or judge whether Save is really locked: it only demands
 *           that the failure is recorded somewhere.
 * Blind spots: a read and a save in two different files; a save to another
 *           address than the read; PATCH; an error that is looked at and then
 *           treated as an answer (`const answered = data || error`); a bare
 *           `await` whose caller drops the failure (an async function run in
 *           an effect with no `try`).
 * Related:  scripts/checks/failed-read-then-save-guard.sh (the entry point).
 * History:  MEH-3625 (23/12/2026: five screens did this).
 *
 * WHAT COUNTS AS «RECORDED»
 *   The read's `.catch(…)`, or the `catch` block after an awaited read, names
 *   something with «error» or «fail» in it outside a comment (setLoadError(true),
 *   setState("failed")). For an SWR read, the file looks at its `.error`.
 *   Escape for one read: `guard-ok: <reason>` on its line or the one above.
 *
 * USAGE  node scripts/checks/lib/failed_read_then_save.mjs [--self-test] [root]
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SCAN_DIRS = ["frontend/app", "frontend/components", "frontend/lib"];
const SKIP_RE = /(__tests__|\.test\.|\.spec\.|\/generated\/|node_modules|\.next)/;
const EXT_RE = /\.(js|jsx|ts|tsx)$/;
const RECORDED_RE = /err(or)?(?![a-z])|error|fail/i;
const OK_RE = /guard-ok:\s*\S/;

/** Comments become spaces, so offsets and line numbers stay the same. */
function blankComments(text) {
  return text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m, str) =>
    str ? m : m.replace(/[^\n]/g, " "));
}

/** The offset just after the bracket that closes the one at `open`. */
function closeOf(text, open) {
  const pair = { "(": ")", "{": "}" };
  const want = pair[text[open]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === text[open]) depth++;
    else if (c === want && --depth === 0) return i + 1;
  }
  return text.length;
}

/** The failure handler of `.then(ok, failed)`, or null. */
function secondArgOf(text, open, end) {
  for (let i = open + 1; i < end - 1; i++) {
    if (text[i] === "(" || text[i] === "{") i = closeOf(text, i) - 1;
    else if (text[i] === "," && text.slice(i + 1, end - 1).trim()) return `(${text.slice(i + 1, end)}`;
  }
  return null;
}

/** First argument of a call, as an address with every `${…}` written `*`. */
function addressOf(text, open) {
  const inside = text.slice(open + 1, closeOf(text, open) - 1).trim();
  let raw = /^(`(?:\\.|[^`\\])*`|"[^"]*"|'[^']*'|[\w.$]+)/.exec(inside)?.[1];
  if (!raw) return null;
  if (/^[\w.$]+$/.test(raw)) {
    const decl = new RegExp(`(?:const|let)\\s+${raw.replace(/[\\.$]/g, "\\$&")}\\s*=\\s*(\`[^\`]*\`|"[^"]*"|'[^']*')`).exec(text);
    if (!decl) return raw; // the same name read and saved is the same address
    raw = decl[1];
  }
  return raw.slice(1, -1).replace(/\$\{[^}]*\}/g, "*").replace(/\?.*$/, "");
}

const calls = (text, re) => [...text.matchAll(re)].map((m) => ({ m, open: m.index + m[0].length - 1 }));

/** @returns {{line:number,address:string}[]} reads whose failure is dropped */
export function droppedReads(source) {
  const text = blankComments(source);
  const lines = source.split("\n");
  const saved = new Set(calls(text, /\bapi\s*\.(?:put|post)\s*\(/g).map((c) => addressOf(text, c.open)).filter(Boolean));
  if (!saved.size) return [];
  const out = [];
  const report = (index, address) => {
    const line = text.slice(0, index).split("\n").length;
    if (![lines[line - 1], lines[line - 2]].some((l) => OK_RE.test(l || ""))) out.push({ line, address });
  };
  for (const { m, open } of calls(text, /\bapi\s*\.get\s*\(/g)) {
    const address = addressOf(text, open);
    if (!saved.has(address)) continue;
    let end = closeOf(text, open);
    let handler = null;
    for (let link; (link = /^\s*\.(\w+)\s*\(/.exec(text.slice(end))); ) {
      const at = end + link[0].length - 1;
      const next = closeOf(text, at);
      if (link[1] === "catch") handler = text.slice(at, next);
      if (link[1] === "then") handler = secondArgOf(text, at, next) ?? handler;
      end = next;
    }
    if (handler === null) {
      // the innermost `try { … }` around the read, and the catch after it
      for (const t of text.slice(0, m.index).matchAll(/\btry\s*\{/g)) {
        const shut = closeOf(text, t.index + t[0].length - 1);
        const block = shut > m.index && /^\s*catch\s*(\([^)]*\)\s*)?\{/.exec(text.slice(shut));
        if (block) handler = text.slice(shut, closeOf(text, shut + block[0].length - 1)).trim();
      }
    }
    // `await` or `return` with no handler passes the failure to the caller
    if (handler === null && /\b(await|return)\s*$/.test(text.slice(0, m.index))) continue;
    // useKeyedRead hands its reader's failure back as `.error`
    if (handler === null && /\buseKeyedRead\s*\([^;]*=>\s*$/.test(text.slice(0, m.index))) continue;
    // the parameter alone, `catch (err) {}`, records nothing
    // and neither does logging, or a constant named …_FAILSAFE
    const body = (handler ?? "")
      .replace(/\bconsole\.\w+\s*\([^)]*\)/g, "")
      .replace(/\b[A-Z][A-Z0-9_]+\b/g, "")
     .replace(/^(catch\s*\([^)]*\)|\(\s*(async\s*)?\(?\s*\w*\s*\)?\s*=>)/, "");
    if (!RECORDED_RE.test(body)) report(m.index, address);
  }
  for (const { m, open } of calls(text, /\b(?:const|let)\s+(\w+|\{[^}]*\})\s*=\s*use(?:UserApi|Api|SWR|KeyedRead)\s*\(/g)) {
    const address = addressOf(text, open);
    if (!saved.has(address)) continue;
    const seen = m[1].startsWith("{") ? /\berror\b/.test(m[1]) : new RegExp(`\\b${m[1]}\\.error\\b`).test(text);
    if (!seen) report(m.index, address);
  }
  return out;
}

function walk(root, dir, out) {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (SKIP_RE.test(rel)) continue;
    if (statSync(join(root, rel)).isDirectory()) walk(root, rel, out);
    else if (EXT_RE.test(name)) out.push(rel);
  }
  return out;
}

function selfTest() {
  const put = '\napi.put("/a", form);';
  const cases = [
    ["an empty catch", `api.get("/a").then((r) => set(r.data)).catch(() => {});${put}`, 1],
    ["defaults in the catch", `api\n .get("/a")\n .then((r) => set(r.data))\n .catch(() => setPrefs({ ...DEFAULTS }))\n .finally(done);${put}`, 1],
    ["only a comment says error", `api.get("/a").catch(() => { /* error: ignored */ });${put}`, 1],
    ["await with an empty catch", `try { set(await api.get("/a")); } catch (err) {}${put}`, 1],
    ["no catch at all", `api.get("/a").then((r) => set(r.data));${put}`, 1],
    ["saved with POST", 'api.get("/a").catch(() => {});\napi.post("/a", form);', 1],
    ["passed to the caller", `const load = async () => (await api.get("/a")).data;${put}`, 0],
    ["passed on, with an unrelated catch below", `const load = async () => { await api.get("/a"); };\ntry { x(); } catch {}${put}`, 0],
    ["handed to useKeyedRead", `const list = useKeyedRead(id, () =>\n  api.get("/a").then((r) => r.data));${put}`, 0],
    ["a named reader with no catch", `const load = () => api.get("/a").then(set);${put}`, 1],
    ["only logged", `api.get("/a").then(set).catch((err) => console.error(err));${put}`, 1],
    ["a constant with «fail» in its name", `api.get("/a").then(set).catch(() => set(DEFAULT_FAILSAFE));${put}`, 1],
    ["recorded by then's second handler", `api.get("/a").then((r) => set(r.data), () => setLoadError(true));${put}`, 0],
    ["then's second handler drops it", `api.get("/a").then((r) => set(r.data), () => set(null));${put}`, 1],
    ["the address in a constant and a template", 'const U = `/x/${id}`;\napi.get(`/x/${other}`).catch(() => null);\napi.put(U, f);', 1],
    ["SWR, error unread", `const read = useUserApi("/a");\nuse(read.data);${put}`, 1],
    ["recorded", `api.get("/a").then((r) => set(r.data)).catch(() => setLoadError(true));${put}`, 0],
    ["recorded as a state", `api.get("/a").catch(() => setRead("failed"));${put}`, 0],
    ["await, recorded", `try { set(await api.get("/a")); } catch (err) { setError(err); }${put}`, 0],
    ["SWR, error read", `const read = useUserApi("/a");\nif (read.error) stop();${put}`, 0],
    ["a read nobody saves back", 'api.get("/b").catch(() => {});\napi.put("/a", f);', 0],
    ["an explained exception", `// guard-ok: the save sends one field\napi.get("/a").catch(() => {});${put}`, 0],
  ];
  for (const [name, source, want] of cases) {
    const got = droppedReads(source).length;
    if (got !== want) throw new Error(`self-test «${name}»: ${got} finding(s), expected ${want}`);
  }
  console.log(`failed-read-then-save: self-test ok (${cases.length} cases)`);
}

if (process.argv.includes("--self-test")) selfTest();
else {
  const root = process.argv[2] ?? ".";
  const files = SCAN_DIRS.flatMap((d) => walk(root, d, []));
  if (files.length < 100) { console.error(`failed-read-then-save: only ${files.length} files scanned, the result is void`); process.exit(1); }
  const found = files.flatMap((f) => droppedReads(readFileSync(join(root, f), "utf8")).map((h) => ({ f, ...h })));
  for (const { f, line, address } of found) {
    console.error(`${f}:${line}: reads ${address} and saves it back, but drops a failed read. Show ListLoadError with a retry and lock Save until the read answered (see AlertPrefsPanel.jsx).`);
  }
  console.log(`failed-read-then-save: ${files.length} files, ${found.length} finding(s)`);
  process.exit(found.length ? 1 : 0);
}
