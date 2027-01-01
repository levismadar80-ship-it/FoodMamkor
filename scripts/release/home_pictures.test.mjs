// Self-test of scripts/release/home_pictures.mjs: the parts that need no browser.
// Run: node --test scripts/release/home_pictures.test.mjs (CI: visual-review-selftest.sh)
import assert from "node:assert/strict";
import test from "node:test";
import { deploymentIn, verifySide } from "./deployed_revision.mjs";
import { onlyNew, parseArgs, summary } from "./home_pictures.mjs";

test("a finding the live page already has is not reported, also when its numbers moved", () => {
  const live = ["[WARN] Empty strip between two bands of one colour: 46px at y=900"];
  assert.deepEqual(onlyNew(["[WARN] Empty strip between two bands of one colour: 48px at y=1522"], live), []);
});

test("a finding only the new page has is reported in words", () => {
  const fresh = onlyNew(["[WARN] Empty strip: 48px"], ["[HIGH] Broken image: a.jpg"]);
  assert.deepEqual(fresh, ["[WARN] Empty strip: 48px"]);
  assert.match(summary([{ title: "טלפון", fresh }], []), /טלפון[\s\S]*Empty strip/);
});

test("nothing new is said, not left empty", () => {
  assert.match(summary([{ title: "מחשב", fresh: [] }], []), /לא מצאה משהו חדש/);
});

test("the live site and staging are the two sides unless told otherwise; a wrong argument stops", () => {
  const a = parseArgs(["--out", "x"]);
  assert.equal(a.live, "https://mehamakor.co.il");
  assert.equal(a.next, "https://staging.mehamakor.co.il");
  assert.throws(() => parseArgs([]), /--out/);
  assert.throws(() => parseArgs(["--out", "x", "--liv", "y"]), /--liv/);
});

test("a finding the live page has, but much bigger now, is reported with both sizes", () => {
  const strip = (px, y) => `[WARN] Empty strip: ${px}px between "a" and "b", at y=${y}`;
  const fresh = onlyNew([strip(80, 1500)], [strip(2, 900)]);
  assert.equal(fresh.length, 1);
  assert.match(fresh[0], /80px[\s\S]*באתר עכשיו[\s\S]* 2px/);
  assert.deepEqual(onlyNew([strip(48, 1), strip(48, 2)], [strip(48, 1)]), [strip(48, 2)], "a second one of the same is new");
});

/** GitHub with three commits: c3 (docs only, not built) on c2 (a page) on c1. */
const github = (path) => {
  const built = { c1: "AAA", c2: "BBB", c3: "SKIPPED" };
  const [, sha] = path.match(/^commits\/(\w+)\/status/) ?? [];
  if (sha) return { statuses: [{ context: "Vercel", state: "success", target_url: `https://vercel.com/t/p/${built[sha]}` }] };
  if (path.startsWith("commits?")) return ["c3", "c2", "c1"].map((s) => ({ sha: s }));
  if (path === "compare/c2...c3") return { status: "ahead", files: [{ filename: "docs/a.md" }] };
  if (path === "compare/c1...c3") return { status: "ahead", files: [{ filename: "docs/a.md" }, { filename: "frontend/app/page.js" }] };
  throw new Error(`unexpected ${path}`);
};
const side = (deployments, backends) => verifySide(async (p) => github(p), { title: "x", head: "c3", deployments, backends });

test("the pictures are proof when the site runs the expected commit, or one with the same code", async () => {
  const r = await side(["dpl_BBB", "dpl_BBB"], ["c1", "c1"]);
  assert.equal(r.ok, true, r.line);
  assert.match(r.line, /c2[\s\S]*c1[\s\S]*c3/, "both revisions and the expected one are written");
  assert.match(summary([], [r]), /אומתו/);
});

test("an older site, one that moved between the pictures, or one nobody can name is not proof", async () => {
  for (const [why, d, b] of [
    ["the deploy has not landed", ["dpl_AAA", "dpl_AAA"], ["c3", "c3"]],
    ["the site moved between two pictures", ["dpl_AAA", "dpl_BBB"], ["c3", "c3"]],
    ["the server moved between two pictures", ["dpl_BBB", "dpl_BBB"], ["c1", "c3"]],
    ["a deployment of no known commit", ["dpl_ZZZ", "dpl_ZZZ"], ["c3", "c3"]],
    ["the page names no deployment", [null, null], ["c3", "c3"]],
    ["the server gives no commit", ["dpl_BBB", "dpl_BBB"], [null, null]],
    ["GitHub does not answer", ["dpl_BBB", "dpl_BBB"], ["c9", "c9"]],
  ]) {
    const r = await side(d, b);
    assert.equal(r.ok, false, why);
    assert.match(summary([], [r]), /לא מספיקות כהוכחה/, why);
  }
  assert.match(summary([], []), /לא מספיקות כהוכחה/, "versions that were not checked are not proof either");
});

test("the deployment is read from the HTML the server sent; a page without the mark gives none", () => {
  assert.equal(deploymentIn('<!DOCTYPE html><html lang="he" dir="rtl" data-dpl-id="dpl_abc" class="x"><head>'), "dpl_abc");
  assert.equal(deploymentIn('<!DOCTYPE html><html lang="he" dir="rtl"><head>'), null);
});
