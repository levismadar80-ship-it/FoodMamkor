#!/usr/bin/env node
// @ts-check
/**
 * Module:   git-json-merge
 * Purpose:  A git merge driver for the message files (frontend/messages/*.json):
 *           a three-way merge by key, so two branches that add different keys
 *           next to each other merge cleanly instead of conflicting on lines.
 * How:      the file is merged as TEXT first (git merge-file --union, which
 *           keeps both sides of a conflicting hunk), a missing comma between
 *           two added entries is restored, and the result is accepted only if
 *           it parses to exactly what the key-by-key merge (merge3) says. So
 *           the file keeps its own layout (blank lines, one-line objects) and
 *           only the merged lines change. A real conflict gets git's normal
 *           conflict markers, as without the driver.
 * Does NOT: run on GitHub (it ignores merge drivers). It runs where a thread
 *           merges staging locally, through scripts/merge-staging.sh, which
 *           registers it. A key changed to two different values is still a
 *           conflict: the driver keeps ours, lists the keys and exits 1.
 * Related:  .gitattributes (merge=json3), scripts/merge-staging.sh.
 * History:  MEH-4440 (Sapir 08/12: resolve the mechanical conflicts the way
 *           lockfiles do).
 *
 * USAGE  node scripts/git-json-merge.mjs <base %O> <ours %A> <theirs %B>
 *        node scripts/git-json-merge.mjs --self-test
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Three-way merge of two JSON values against their common base.
 * @param {any} base @param {any} ours @param {any} theirs @param {string} path
 * @param {string[]} conflicts  collects the dotted paths that both sides changed
 * @returns {any}
 */
export function merge3(base, ours, theirs, path, conflicts) {
  if (same(ours, theirs)) return ours;
  if (same(base, ours)) return theirs;
  if (same(base, theirs)) return ours;
  if (!isObj(ours) || !isObj(theirs)) {
    conflicts.push(path || "(root)");
    return ours;
  }
  const b = isObj(base) ? base : {};
  /** @type {Record<string, any>} */
  const out = {};
  // Ours keeps its order; a key theirs added is placed after the key that
  // precedes it in theirs, so a block added in the middle stays there.
  const order = Object.keys(ours);
  const theirsKeys = Object.keys(theirs);
  theirsKeys.forEach((k, i) => {
    if (k in ours || k in b) return;
    let at = order.length;
    for (let j = i - 1; j >= 0; j--) {
      const idx = order.indexOf(theirsKeys[j]);
      if (idx !== -1) { at = idx + 1; break; }
    }
    order.splice(at, 0, k);
  });
  // A key ours deleted is not in `order`; visit it too, so a change theirs
  // made to it is reported instead of silently dropped.
  const visit = [...order, ...theirsKeys.filter((k) => !order.includes(k))];
  for (const k of visit) {
    const p = path ? `${path}.${k}` : k;
    const inO = k in ours, inT = k in theirs, inB = k in b;
    if (inO && inT) out[k] = merge3(b[k], ours[k], theirs[k], p, conflicts);
    else if (inO && !inT) {
      if (!inB) out[k] = ours[k]; // ours added it
      else if (!same(b[k], ours[k])) { conflicts.push(p); out[k] = ours[k]; } // theirs deleted, ours changed
      // else: theirs deleted, ours untouched → deleted
    } else if (!inO && inT) {
      if (!inB) out[k] = theirs[k]; // theirs added it
      else if (!same(b[k], theirs[k])) { conflicts.push(p); } // ours deleted, theirs changed: stays deleted, flagged
      // else: ours deleted, theirs untouched → deleted
    }
  }
  return out;
}

const read = (f) => {
  const s = readFileSync(f, "utf8");
  return s.trim() ? JSON.parse(s) : {};
};

function selfTest() {
  let failed = 0;
  const check = (name, ok) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}`); if (!ok) failed++; };
  const base = { a: { x: "1", y: "2" }, b: "b" };
  let c = [];
  let m = merge3(base, { a: { x: "1", y: "2", o: "O" }, b: "b" }, { a: { x: "1", t: "T", y: "2" }, b: "b" }, "", c);
  check("both add different keys → both kept", c.length === 0 && m.a.o === "O" && m.a.t === "T");
  check("theirs' new key keeps its place (after x)", Object.keys(m.a).join() === "x,t,y,o");
  c = [];
  m = merge3(base, { a: { x: "1", y: "2" }, b: "B1" }, { a: { x: "X", y: "2" }, b: "b" }, "", c);
  check("each side changes a different key → both changes", c.length === 0 && m.b === "B1" && m.a.x === "X");
  c = [];
  m = merge3(base, { a: { x: "o", y: "2" }, b: "b" }, { a: { x: "t", y: "2" }, b: "b" }, "", c);
  check("same key, two values → conflict, ours kept", c.join() === "a.x" && m.a.x === "o");
  c = [];
  m = merge3(base, { a: { x: "1" }, b: "b" }, { a: { x: "1", y: "2" }, b: "b" }, "", c);
  check("ours deleted, theirs untouched → deleted", c.length === 0 && !("y" in m.a));
  c = [];
  m = merge3(base, { a: { x: "1" }, b: "b" }, { a: { x: "1", y: "Y" }, b: "b" }, "", c);
  check("ours deleted, theirs changed → conflict", c.join() === "a.y");
  c = [];
  m = merge3({ a: "1" }, { a: ["x"] }, { a: ["y"] }, "", c);
  check("both change an array differently → conflict", c.join() === "a");
  // Anchored to the real files, at TEXT level: two branches that each add a
  // key at the end of the same block merge cleanly, and every other line of
  // the file is byte-for-byte unchanged (layout kept).
  for (const name of ["he.json", "en.json"]) {
    const path = new URL(`../frontend/messages/${name}`, import.meta.url).pathname;
    const text = readFileSync(path, "utf8");
    const addAfter = (t, line) => t.replace('"back_to_top": ', `${line}\n    "back_to_top": `);
    const ours = addAfter(text, '    "zz_ours": "A",');
    const theirs = addAfter(text, '    "zz_theirs": "B",');
    const r = mergeText(text, ours, theirs);
    check(`${name}: adjacent additions merge cleanly`, r.ok);
    const outLines = r.ok ? r.text.split("\n") : [];
    const extra = outLines.length - text.split("\n").length;
    // At the END of a block: each side adds a comma to the last line and a
    // new last line without one; the union needs the comma restored.
    const atEnd = (t, line) => t.replace(/("back_to_top": "[^"]*")\n/, `$1,\n${line}\n`);
    const r2 = mergeText(text, atEnd(text, '    "zz_ours": "A"'), atEnd(text, '    "zz_theirs": "B"'));
    check(`${name}: additions at the end of a block merge, comma restored`,
      r2.ok && r2.text.split("\n").length === text.split("\n").length + 2);
    check(`${name}: layout kept, only the 2 added lines differ`, r.ok && extra === 2 && r.text.replace(/\n\s*"zz_(ours|theirs)": "[AB]",/g, "") === text);
  }
  if (failed) { console.error(`${failed} self-test case(s) failed`); process.exit(1); }
  console.log("self-test: all cases passed");
}

/** Equal values, ignoring key order. @param {any} a @param {any} b @returns {boolean} */
function deepEqual(a, b) {
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => k in b && deepEqual(a[k], b[k]));
  }
  return same(a, b);
}

/**
 * Text merge that keeps the file's layout; accepted only if it parses to the
 * key-by-key merge.
 * @param {string} baseText @param {string} oursText @param {string} theirsText
 * @returns {{ ok: true, text: string } | { ok: false, conflicts: string[] }}
 */
export function mergeText(baseText, oursText, theirsText) {
  /** @type {string[]} */
  const conflicts = [];
  const want = merge3(JSON.parse(baseText), JSON.parse(oursText), JSON.parse(theirsText), "", conflicts);
  if (conflicts.length) return { ok: false, conflicts };
  const dir = mkdtempSync(join(tmpdir(), "json3-"));
  const [o, b, t] = ["ours", "base", "theirs"].map((n) => join(dir, n));
  writeFileSync(o, oursText); writeFileSync(b, baseText); writeFileSync(t, theirsText);
  const union = spawnSync("git", ["merge-file", "-p", "--union", o, b, t], { encoding: "utf8" }).stdout ?? "";
  // Two entries added side by side: the first has no trailing comma.
  const fixed = union.replace(/([^,{[\s])(\n\s*")/g, "$1,$2");
  try {
    if (deepEqual(JSON.parse(fixed), want)) return { ok: true, text: fixed };
  } catch { /* falls through */ }
  // The text merge could not express it (e.g. a key moved): write the merged
  // object in the standard layout instead. Correct, but it reflows the file.
  return { ok: true, text: `${JSON.stringify(want, null, 2)}\n` };
}

const [, , ...args] = process.argv;
if (args[0] === "--self-test") selfTest();
else if (args.length === 3) {
  const [basePath, oursPath, theirsPath] = args;
  let r;
  try {
    r = mergeText(readFileSync(basePath, "utf8"), readFileSync(oursPath, "utf8"), readFileSync(theirsPath, "utf8"));
  } catch (e) {
    r = { ok: false, conflicts: [`not valid JSON: ${e instanceof Error ? e.message : e}`] };
  }
  if (r.ok) {
    writeFileSync(oursPath, r.text);
  } else {
    // Hand git's own conflict markers back, so the file looks exactly as it
    // would without the driver and nothing from either side is dropped.
    spawnSync("git", ["merge-file", "-L", "ours", "-L", "base", "-L", "staging", oursPath, basePath, theirsPath]);
    console.error(`git-json-merge: both sides changed ${r.conflicts.join(", ")} — conflict markers left in ${oursPath}.`);
    process.exit(1);
  }
} else if (import.meta.url === `file://${process.argv[1]}`) {
  console.error("usage: git-json-merge.mjs <base> <ours> <theirs> | --self-test");
  process.exit(2);
}
