// Self-test of frontend/e2e/_responsive-checks.mjs: each check gets a page
// with the bug (must be found) and one without (must not), measured in a real
// browser at the widths the sweep uses. Pages are served by page.route on a
// fixed origin, no server.
// Run: node --test scripts/qa/responsive-checks.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(join(ROOT, "frontend/package.json"))("playwright");
const R = await import(pathToFileURL(join(ROOT, "frontend/e2e/_responsive-checks.mjs")).href);
const ORIGIN = "http://fixture.example";

const shell = (body) =>
  `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0;font:16px sans-serif}button{height:40px}</style></head><body>${body}</body></html>`;

let browser;
before(async () => {
  browser = await chromium.launch().catch(() => chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }));
});
after(() => browser?.close());

/** collectLayout at every width the sweep uses. */
async function measure(html, widths = R.WIDTHS) {
  const by = {};
  for (const [w, viewport] of widths) {
    const ctx = await browser.newContext({ viewport });
    await ctx.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: "text/html", body: html }));
    const page = await ctx.newPage();
    await page.goto(`${ORIGIN}/`);
    by[w] = await R.collectLayout(page);
    await ctx.close();
  }
  return by;
}
const only = (problems, re) => problems.filter((p) => re.test(p));

// The PR #6632 shape: the bar is one scrolling row on the phone, and wraps to
// two rows on desktop. The fixed version keeps it one line everywhere.
const BAR = (desktopWraps) =>
  shell(`<style>
    #bar{display:flex;gap:8px;overflow-x:auto;flex-wrap:nowrap}
    #bar button{flex:none;width:150px}
    @media (min-width:1000px){#bar{overflow:visible;flex-wrap:${desktopWraps ? "wrap" : "nowrap"};width:${desktopWraps ? "500px" : "auto"}}}
  </style><main><div id="bar" data-testid="discovery-bar">${["הכל", "משלוח", "איסוף", "פתוח עכשיו", "טבעוני"].map((l) => `<button>${l}</button>`).join("")}</div></main>`);

test("a bar that wraps only on desktop is found (HIGH); one line at every width is not", async () => {
  const bad = only(R.crossWidth(await measure(BAR(true))), /Row wraps/);
  assert.equal(bad.length, 1, bad.join("\n"));
  assert.match(bad[0], /^\[HIGH\] Row wraps: div«discovery-bar» on 2 lines at 1024, 1280, one line at 390, 768/);
  assert.deepEqual(only(R.crossWidth(await measure(BAR(false))), /Row wraps/), []);
});

test("a row that wraps only on the phone is ordinary reflow (LOW)", async () => {
  const html = shell(`<main><div data-testid="chips" style="display:flex;flex-wrap:wrap;gap:8px">${"<button style='width:160px'>א</button>".repeat(3)}</div></main>`);
  const p = only(R.crossWidth(await measure(html)), /Row wraps/);
  assert.equal(p.length, 1, p.join("\n"));
  assert.match(p[0], /^\[LOW\] \[SMALL RANGE\] Row wraps: div«chips» on 2 lines at 390, one line at 768, 1024, 1280/);
});

// A control on the phone that desktop lacks, and a label both on the row and in «סינון».
const INVENTORY = (desktopHasMap) =>
  shell(`<style>.ph{display:inline-block}.dk{display:${desktopHasMap ? "inline-block" : "none"}}@media (min-width:1000px){.ph{display:none}}</style>
  <header><button class="ph">הצגה במפה</button><button class="dk" style="display:none">x</button></header>
  <main><button class="${desktopHasMap ? "" : "ph"}">הצגה במפה</button>
  <button aria-controls="filter-sheet-panel" onclick="document.getElementById('filter-sheet-panel').hidden=false">סינון (2)</button>
  <button>משלוח</button></main>
  <div id="filter-sheet-panel" role="dialog" hidden><button>${desktopHasMap ? "פתוח עכשיו" : "משלוח"}</button><button>הצגת תוצאות</button></div>
  <script>addEventListener('keydown',e=>{if(e.key==='Escape')document.getElementById('filter-sheet-panel').hidden=true})</script>`);

test("a label on the phone only, and a label both on the row and in the sheet, are found", async () => {
  const p = R.crossWidth(await measure(INVENTORY(false)));
  assert.equal(only(p, /Phone ≠ desktop: «הצגה במפה» at 390 not at 1280/).length, 1, p.join("\n"));
  // The row's «משלוח» is also in the sheet: once per width.
  assert.equal(only(p, /Row and sheet: «משלוח»/).length, 4, p.join("\n"));
  // The count «(2)» does not make «סינון» a different label per width.
  assert.deepEqual(only(p, /(Phone ≠ desktop|One width only): «סינון/), []);
});

test("the same controls at every width, nothing in the sheet twice: no inventory finding", async () => {
  const p = R.crossWidth(await measure(INVENTORY(true)));
  assert.deepEqual(only(p, /Phone ≠ desktop|One width only|Row and sheet/), [], p.join("\n"));
});

test("the sheet was really opened and read (a control found only inside it)", async () => {
  const by = await measure(INVENTORY(true), [R.WIDTHS[0]]);
  assert.ok(by["390"].sheet?.includes("פתוח עכשיו"), JSON.stringify(by["390"].sheet));
});

// Overlap and edge failures, one of them at a single width (small range).
const LAYOUT = (bad) =>
  shell(`<style>@media (min-width:700px) and (max-width:800px){#b{margin-inline-start:${bad ? "-60px" : "0"}}}</style>
  <main><div style="display:flex"><button id="a" style="width:100px">ראשון</button><button id="b" style="width:100px">שני</button></div>
  <div style="border:1px solid #000;width:200px"><button style="width:${bad ? 260 : 180}px">ארוך</button></div>
  <button style="width:${bad ? "calc(100vw + 40px)" : "100%"}">רחב</button></main>`);

test("overlap (at one width: small range), past the container and past the screen edge are found", async () => {
  const p = R.crossWidth(await measure(LAYOUT(true)));
  assert.equal(only(p, /^\[HIGH\] \[SMALL RANGE\] Overlap: .*«a».*«b».* at 768 /).length, 1, p.join("\n"));
  assert.equal(only(p, /^\[HIGH\] Past its container: button«ארוך» at 390 .*1280/).length, 1, p.join("\n"));
  assert.equal(only(p, /^\[HIGH\] Past the screen edge: button«רחב»/).length, 1, p.join("\n"));
});

test("the same layout without the faults: no layout finding", async () => {
  const p = R.crossWidth(await measure(LAYOUT(false)));
  assert.deepEqual(only(p, /Overlap|Past/), [], p.join("\n"));
});

// Not collisions: a button laid over a card link on purpose (wholly inside
// it), and two inline links that wrap onto the same lines.
const NOT_COLLISIONS = shell(`<main><div style="position:relative;width:300px">
  <a href="/p" style="display:block;height:200px">כרטיס</a>
  <button style="position:absolute;top:8px;inset-inline-end:8px;width:44px">לב</button></div>
  <p style="width:120px">קראו את <a href="/t">לתנאי השימוש של האתר</a> ואת <a href="/p">למדיניות הפרטיות שלנו</a></p></main>`);

test("a control laid wholly over a card link, and wrapped inline links, are not overlaps", async () => {
  const p = R.crossWidth(await measure(NOT_COLLISIONS));
  assert.deepEqual(only(p, /Overlap/), [], p.join("\n"));
});

// A chip scrolled out of a horizontal row is clipped by the row; a button
// beyond the row's edge sits where the chip would be. Not an overlap: the
// chip is not visible there (the #6632 preview, /map at 1024).
const CLIPPED = (clip) => shell(`<main><div style="position:relative;height:120px" dir="ltr">
  <div style="position:absolute;left:200px;top:0;width:200px;display:flex;${clip ? "overflow-x:auto" : ""}">
    <button style="flex:none;width:150px">א</button><button style="flex:none;width:150px">ב</button><button style="flex:none;width:150px">ג</button></div>
  <button style="position:absolute;left:520px;top:20px;width:100px;z-index:2">מעל</button></div></main>`);
const WIDE = R.WIDTHS.filter(([w]) => Number(w) >= 1024);

test("a chip clipped by its scrolling row does not overlap what lies beyond the row", async () => {
  const bug = R.crossWidth(await measure(CLIPPED(false), WIDE));
  assert.equal(only(bug, /Overlap: .*«ג».*«מעל»/).length, 1, bug.join("\n")); // control: unclipped, it does
  const p = R.crossWidth(await measure(CLIPPED(true), WIDE));
  assert.deepEqual(only(p, /Overlap/), [], p.join("\n"));
});

// A floating bubble (fixed, small) over the page text, and the same bubble
// where no text is.
const BUBBLE = (top) => shell(`<main><p>טקסט ארוך שממלא את כל השורה של הכרטיס הראשון בעמוד</p></main>
  <div aria-label="צ׳אט" style="position:fixed;top:${top}px;inset-inline-start:10px;width:60px;height:60px;background:#2e6853;border-radius:30px"></div>`);

test("a small fixed bubble over text is found; the same bubble over empty space is not", async () => {
  const p = R.crossWidth(await measure(BUBBLE(4)));
  assert.equal(only(p, /^\[HIGH\] Floating element covers text: div«צ׳אט» at 390 .*1280/).length, 1, p.join("\n"));
  const ok = R.crossWidth(await measure(BUBBLE(500)));
  assert.deepEqual(only(ok, /Floating/), [], ok.join("\n"));
});

// RTL: a short line sits at the right of a full-width <p>; the bubble at
// the left covers only the empty part of the box, no glyph.
const BUBBLE_EMPTY_SIDE = shell(`<main><p>קצר</p></main>
  <div aria-label="צ׳אט" style="position:fixed;top:4px;left:10px;width:60px;height:60px;background:#2e6853"></div>`);

test("a bubble over the empty part of a text box, no glyph under it, is not found", async () => {
  const p = R.crossWidth(await measure(BUBBLE_EMPTY_SIDE));
  assert.deepEqual(only(p, /Floating/), [], p.join("\n"));
});

// A card row in a grid: one column on the phone, three on desktop, so the
// row is narrower at 1024/1280 and wraps there by ordinary reflow (LOW).
const GRID = shell(`<main><style>.g{display:grid;grid-template-columns:1fr}@media(min-width:1000px){.g{grid-template-columns:1fr 1fr 1fr}}</style>
  <div class="g"><div data-testid="card-row" style="display:flex;flex-wrap:wrap;gap:8px">
  <button style="width:180px">אחד</button><button style="width:180px">שתיים</button></div></div></main>`);

test("a card row that wraps only because its grid column is narrower on desktop is LOW, not HIGH", async () => {
  const p = R.crossWidth(await measure(GRID));
  assert.equal(only(p, /^\[LOW\].*Row wraps: div«card-row»/).length, 1, p.join("\n"));
  assert.deepEqual(only(p, /^\[HIGH\].*Row wraps/), [], p.join("\n"));
});

test("a layout probe that threw is reported NOT CHECKED, never as a clean page", () => {
  const L = { header: [], main: [], sheet: null, out: [], rows: [] };
  const p = R.crossWidth({ 390: L, 1280: { ...L, error: "boom" } });
  assert.equal(only(p, /^\[NOT CHECKED\] Layout probe failed at 1280: boom/).length, 1, p.join("\n"));
});

// Two buttons that overlap only between 600 and 679px: none of the four
// fixed widths sees it; the 40px band does.
const NARROW_BAND = (bug) => shell(`<main><style>${bug ? "@media (min-width:600px) and (max-width:679px){.b{margin-inline-start:-60px}}" : ""}</style>
  <div style="display:flex;gap:8px;padding:20px"><button style="width:120px">ראשון</button><button class="b" style="width:120px;position:relative;top:10px">שני</button></div></main>`);

async function band(html) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: "text/html", body: html }));
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/`);
  const by = await R.bandLayouts(page);
  const back = page.viewportSize();
  await ctx.close();
  return { by, back };
}

test("an overlap only between the fixed widths is found by the band; without it, nothing", async () => {
  const { by, back } = await band(NARROW_BAND(true));
  assert.deepEqual(back, { width: 1280, height: 800 }, "viewport put back");
  const fixedOnly = R.crossWidth(await measure(NARROW_BAND(true)));
  assert.deepEqual(only(fixedOnly, /Overlap/), [], "control: the four widths miss it");
  const p = R.bandFindings(by);
  assert.equal(only(p, /^\[HIGH\] \[BAND 600–640\] Overlap: .*«ראשון».*«שני»/).length, 1, p.join("\n"));
  const ok = R.bandFindings((await band(NARROW_BAND(false))).by);
  assert.deepEqual(ok, [], ok.join("\n"));
});

test("bandFindings leaves a failure seen at a fixed width to the four-width check", () => {
  const f = { kind: "collision", sig: "a × b", detail: "" };
  const by = {};
  for (const w of R.BAND) by[w] = { out: w >= 360 && w <= 440 ? [f] : [], rows: [] };
  assert.deepEqual(R.bandFindings(by), []); // 390 is inside 360–440
  const by2 = {};
  for (const w of R.BAND) by2[w] = { out: w >= 480 && w <= 520 ? [f] : [], rows: [] };
  assert.equal(R.bandFindings(by2).length, 1);
});

test("crossWidth: fewer than two widths compares nothing; a missing width is left out", () => {
  const L = { header: [], main: ["א"], sheet: null, out: [], rows: [] };
  assert.deepEqual(R.crossWidth({ 390: L }), []);
  assert.deepEqual(R.crossWidth({ 390: L, 768: null, 1280: L }), []);
});

test("normLabel drops counts and numbers, keeps the words", () => {
  assert.equal(R.normLabel(" סינון (2) "), "סינון");
  assert.equal(R.normLabel("24 בתי עסק"), "בתי עסק");
});
