// Self-test of screens.mjs. Run: node --test scripts/qa/screens.test.mjs
// A scratch git repo with a small frontend stands in for the real one, so a
// changed import, text or layout is a real commit and a real diff.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { changeReader, formatIndex, launchChromium, parseIndex, patternOf, plan, readStore, reportSave, save, staleReason } from "./screens.mjs";

const repo = mkdtempSync(join(tmpdir(), "screens-repo-"));
const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }).trim();
const put = (f, text) => {
  mkdirSync(dirname(join(repo, f)), { recursive: true });
  writeFileSync(join(repo, f), text);
};
const commit = () => (git("add", "-A"), git("commit", "-qm", "x"), git("rev-parse", "--short=9", "HEAD"));
const L = "frontend/app/[locale]";
const ROUTES = ["/", "/cart", "/events", "/events/[id]", "/producers/[category]"];

git("init", "-q");
put(`${L}/layout.js`, 'import H from "@/components/Header"; export default H;');
put("frontend/components/Header.jsx", "export default 1;");
put("frontend/components/Button.jsx", "export default 1;");
put("frontend/components/Money.jsx", 'const t = useTranslations("cart"); t("cart.total"); export default 1;');
put(`${L}/page.js`, "export default 1;");
put(`${L}/cart/page.js`, 'import B from "@/components/Button"; import M from "@/components/Money"; export default B;');
put(`${L}/events/page.js`, 'import B from "../../../components/Button"; export default B;');
put(`${L}/events/layout.js`, "export default 1;");
put(`${L}/events/[id]/page.js`, "export default 1;");
put(`${L}/producers/[category]/page.js`, "export default 1;");
put("frontend/messages/he.json", '{"cart":{"total":"a"}}');
put("backend/app/x.py", "1");
const first = commit();

const changedBy = (files) => {
  for (const [f, text] of Object.entries(files)) put(f, text);
  const since = changeReader(repo)(first);
  const hit = ROUTES.filter((r) => since.reason(r));
  git("add", "-A");
  if (Object.keys(files).length) git("stash", "-q");
  return { hit, since };
};

test("a change reaches only the pages that import it, layouts included", () => {
  assert.deepEqual(changedBy({ "frontend/components/Button.jsx": "2" }).hit, ["/cart", "/events"]);
  assert.deepEqual(changedBy({ [`${L}/cart/page.js`]: "2" }).hit, ["/cart"]);
  assert.deepEqual(changedBy({ [`${L}/events/layout.js`]: "2" }).hit, ["/events", "/events/[id]"]);
  assert.deepEqual(changedBy({ "frontend/components/Header.jsx": "2" }).hit, ROUTES);
});

test("a changed text reaches the pages that show it; no change reaches none", () => {
  assert.deepEqual(changedBy({ "frontend/messages/he.json": '{"cart":{"total":"b"}}' }).hit, ["/cart"]);
  assert.deepEqual(changedBy({}).hit, []);
});

test("a file read by path, not imported, reaches every page; a component on no page reaches none", () => {
  assert.deepEqual(changedBy({ "frontend/i18n/request.js": "2" }).hit, ROUTES);
  assert.deepEqual(changedBy({ "frontend/app/fonts/a.woff2": "2" }).hit, ROUTES);
  assert.deepEqual(changedBy({ "frontend/components/Unused.jsx": "2" }).hit, []);
  assert.deepEqual(changedBy({ "frontend/app/api/x/route.js": "2", "frontend/knip.json": "2" }).hit, []);
});

test("a server change is named, not judged; an unknown commit is never current", () => {
  const { hit, since } = changedBy({ "backend/app/x.py": "2" });
  assert.deepEqual(hit, []);
  assert.deepEqual(since.backend, ["backend/app/x.py"]);
  assert.match(changeReader(repo)("deadbeef1").reason("/"), /not in this checkout/);
});

const now = new Date("2026-12-24T20:00:00Z");
const row = (o) => ({ route: "/cart", width: "390", viewer: "guest", data: "local demo", commit: first, taken: "2026-12-24T10:00Z", file: "a.jpg", state: "", ignore: "", note: "", ...o });

test("age, a retake note and a missing date make a picture stale", () => {
  const since = changeReader(repo);
  assert.equal(staleReason(row(), "/cart", since, now), null);
  assert.match(staleReason(row({ data: "live content", taken: "2026-12-20T10:00Z" }), "/cart", since, now), /older than 3 days/);
  assert.match(staleReason(row({ note: "retake: still loading" }), "/cart", since, now), /retake/);
  assert.match(staleReason(row({ taken: "" }), "/cart", since, now), /older/);
});

test("plan: a state picture or another width does not cover the page", () => {
  const since = changeReader(repo);
  const got = plan({ routes: ["/cart"], rows: [row(), row({ width: "1280", state: "empty" })], since, now });
  assert.deepEqual(got.map((l) => Boolean(l.current)), [true, false]);
});

test("an address finds its route, a real page before a parameter", () => {
  assert.equal(patternOf("/events/123", ROUTES), "/events/[id]");
  assert.equal(patternOf("/cart", ROUTES), "/cart");
  assert.equal(patternOf("/nope/x/y", ROUTES), null);
});

test("the index survives a tab in a note and an older file without the new columns", () => {
  assert.equal(parseIndex(formatIndex([row({ note: "a\tb" })]))[0].note, "a b");
  const old = parseIndex("route\twidth\tviewer\tdata\tcommit\ttaken\tfile\n/cart\t390\tguest\tlive\tabc\t2026\tf.jpg\n")[0];
  assert.equal(old.file, "f.jpg");
  assert.equal(old.state, "");
});

// ── save: real pictures through a real browser ────────────────────────────
let playwright = null;
for (const at of [new URL("../../frontend/package.json", import.meta.url), join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "x.js")]) {
  try {
    playwright ??= createRequire(at)("playwright");
  } catch {
    /* not installed there */
  }
}
let browser = null;
try {
  browser = playwright && (await launchChromium(playwright.chromium));
} catch {
  /* no browser on this machine: the two tests below say so */
}
after(() => browser?.close());

test("save: the same screen is not copied, a changed one is, an ignored area does not count", { skip: !browser && "no browser here" }, async () => {
  const store = mkdtempSync(join(tmpdir(), "screens-store-"));
  const shoot = async (html, ignore = "") => {
    const dir = mkdtempSync(join(tmpdir(), "screens-shot-"));
    const page = await browser.newPage({ viewport: { width: 390, height: 600 } });
    await page.setContent(`<body style="margin:0;font:20px sans-serif">${html}</body>`);
    await page.screenshot({ path: join(dir, "p.png"), fullPage: true });
    await page.close();
    writeFileSync(join(dir, "index.tsv"), formatIndex([row({ file: "p.png", ignore, taken: new Date().toISOString() })]));
    return dir;
  };
  const at = (s) => ({ store, now: new Date(Date.UTC(2026, 11, 24, 10, 0, s)) });
  const one = await save(await shoot("<p>שלום</p><i>1</i>"), at(1));
  assert.equal(one.rows[0].result, "new");
  const two = await save(await shoot("<p>שלום</p><i>1</i>"), at(2));
  assert.equal(two.rows[0].result, "same");
  assert.deepEqual(readdirSync(two.dir), ["index.tsv"]);
  assert.match(reportSave(two), /1 look the same/);
  const three = await save(await shoot("<p>שלום</p><i>2</i>"), at(3));
  assert.equal(three.rows[0].result, "different");
  const four = await save(await shoot("<p>שלום</p><i>7</i>", "0,40,390,200"), at(4));
  assert.equal(four.rows[0].result, "same");
  // Two names that differ only in Hebrew letters stay two pictures.
  const both = await shoot("<p>x</p>");
  for (const f of ["בית.png", "עגלה.png"]) writeFileSync(join(both, f), readFileSync(join(both, "p.png")));
  writeFileSync(join(both, "index.tsv"), formatIndex(["בית.png", "עגלה.png"].map((file, i) => row({ file, route: `/t${i}`, taken: new Date().toISOString() }))));
  assert.equal(new Set((await save(both, at(5))).rows.map((r) => r.file)).size, 2);
  // Each later row still opens a real file.
  assert.equal(readStore(store).length, 6);
  assert.ok(readFileSync(readStore(store)[1].abs).length > 100);
  await assert.rejects(save(await shoot("<p>x</p>"), at(4)), /EEXIST/);
});

test("save: a difference that a second shot does not repeat is no change; two shots that differ are unstable", { skip: !browser && "no browser here" }, async () => {
  const store = mkdtempSync(join(tmpdir(), "screens-store-"));
  const shoot = async (html) => {
    const dir = mkdtempSync(join(tmpdir(), "screens-shot-"));
    const page = await browser.newPage({ viewport: { width: 390, height: 600 } });
    await page.setContent(`<body style="margin:0;font:20px sans-serif">${html}</body>`);
    await page.screenshot({ path: join(dir, "p.png"), fullPage: true });
    await page.close();
    writeFileSync(join(dir, "index.tsv"), formatIndex([row({ file: "p.png", taken: new Date().toISOString() })]));
    return dir;
  };
  const run = async (s, first, second) => (await save(await shoot(first), { store, now: new Date(Date.UTC(2026, 11, 24, 10, 0, s)), reshoot: async () => join(await shoot(second), "p.png") })).rows[0];
  await run(1, "<p>שלום</p>", "");
  assert.equal((await run(2, "<p>טוען</p>", "<p>שלום</p>")).result, "same");
  const moving = await run(3, "<p>1</p>", "<p>2</p>");
  assert.deepEqual([moving.result, moving.unstable], ["different", true]);
  const real = await run(4, "<p>חדש</p>", "<p>חדש</p>");
  assert.deepEqual([real.result, real.unstable], ["different", false]);
});

test("a sweep's rows: only the two shared widths, and a shot with a hole in it is not shared", async () => {
  const { indexRows } = await import("./discovery-sweep.mjs");
  const shot = (o) => ({ route: "/cart", path: "/cart", viewport: "390", shot: "/x/a.png", problems: [], ...o });
  const rows = indexRows([shot(), shot({ viewport: "768" }), shot({ viewport: "1280", problems: ["[WARN] Broken image: x"] }), shot({ shot: null })], { commit: "abc", local: true, taken: "t" });
  assert.deepEqual(rows.map((r) => [r.width, r.file]), [["390", "a.png"]]);
});

test("a branch commit is refused, and the English home is not the business page", async () => {
  const { refuseBranch, resolveCommit } = await import("./screens.mjs");
  assert.match(refuseBranch(repo, first), /not on origin\/staging/);
  git("update-ref", "refs/remotes/origin/staging", "HEAD");
  assert.equal(refuseBranch(repo, first), null);
  assert.equal(resolveCommit("origin/staging", repo), git("rev-parse", "--short=9", "HEAD"));
  assert.equal(patternOf("/en", ["/", "/[slug]"]), null);
});
