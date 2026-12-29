// Self-test of scripts/release/home_pictures.mjs: the parts that need no browser.
// Run: node --test scripts/release/home_pictures.test.mjs (CI: visual-review-selftest.sh)
import assert from "node:assert/strict";
import test from "node:test";
import { onlyNew, parseArgs, summary } from "./home_pictures.mjs";

test("a finding the live page already has is not reported, also when its numbers moved", () => {
  const live = ["[WARN] Empty strip between two bands of one colour: 64px at y=900"];
  assert.deepEqual(onlyNew(["[WARN] Empty strip between two bands of one colour: 48px at y=1522"], live), []);
});

test("a finding only the new page has is reported in words", () => {
  const fresh = onlyNew(["[WARN] Empty strip: 48px"], ["[HIGH] Broken image: a.jpg"]);
  assert.deepEqual(fresh, ["[WARN] Empty strip: 48px"]);
  assert.match(summary([{ title: "טלפון", fresh }]), /טלפון[\s\S]*Empty strip/);
});

test("nothing new is said, not left empty", () => {
  assert.match(summary([{ title: "מחשב", fresh: [] }]), /לא מצאה משהו חדש/);
});

test("the live site and staging are the two sides unless told otherwise; a wrong argument stops", () => {
  const a = parseArgs(["--out", "x"]);
  assert.equal(a.live, "https://mehamakor.co.il");
  assert.equal(a.next, "https://staging.mehamakor.co.il");
  assert.throws(() => parseArgs([]), /--out/);
  assert.throws(() => parseArgs(["--out", "x", "--liv", "y"]), /--liv/);
});
