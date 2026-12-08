#!/usr/bin/env node
// @ts-check
/**
 * Module:   git-json-merge
 * Purpose:  A git merge driver for the message files (frontend/messages/*.json):
 *           a three-way merge by key, so two branches that add different keys
 *           next to each other merge cleanly instead of conflicting on lines.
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
import { readFileSync, writeFileSync } from "node:fs";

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
  // Anchored to the real file: merging it with itself changes nothing.
  const real = read(new URL("../frontend/messages/he.json", import.meta.url).pathname);
  c = [];
  check("real he.json merged with itself is unchanged", same(merge3(real, real, real, "", c), real) && c.length === 0);
  if (failed) { console.error(`${failed} self-test case(s) failed`); process.exit(1); }
  console.log("self-test: all cases passed");
}

const [, , ...args] = process.argv;
if (args[0] === "--self-test") selfTest();
else if (args.length === 3) {
  const [basePath, oursPath, theirsPath] = args;
  /** @type {string[]} */
  const conflicts = [];
  let merged;
  try {
    merged = merge3(read(basePath), read(oursPath), read(theirsPath), "", conflicts);
  } catch (e) {
    console.error(`git-json-merge: not valid JSON (${e instanceof Error ? e.message : e}); leaving the conflict to git.`);
    process.exit(1);
  }
  if (conflicts.length) {
    console.error(`git-json-merge: both sides changed: ${conflicts.join(", ")}. Kept ours; resolve these keys by hand.`);
    process.exit(1);
  }
  writeFileSync(oursPath, `${JSON.stringify(merged, null, 2)}\n`);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  console.error("usage: git-json-merge.mjs <base> <ours> <theirs> | --self-test");
  process.exit(2);
}
