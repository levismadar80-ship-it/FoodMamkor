// Self-test of frontend/e2e/_discovery-states.mjs: for each of the three
// states, one page with the bug (must be found) and one without (must not).
// Pages are served by page.route on a fixed origin, no server.
// Run: node --test scripts/qa/discovery-states.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(join(ROOT, "frontend/package.json"))("playwright");
const S = await import(pathToFileURL(join(ROOT, "frontend/e2e/_discovery-states.mjs")).href);
const ORIGIN = "http://fixture.example";

const shell = (body, head = "") =>
  `<!doctype html><html dir="rtl"><head><meta charset="utf-8">${head}<style>body{margin:0;font:16px sans-serif}.tall{height:3000px}</style></head><body>${body}</body></html>`;

// Header 0–61 at the top; the list's controls stick at 36, so 25px sit under it.
const STICKY_BAD = shell(`<header style="position:fixed;top:0;inset-inline:0;height:61px;background:#2e6853">h</header>
  <main style="padding-top:61px"><div data-testid="producers-sticky-controls" style="position:sticky;top:36px;height:48px;background:#eee">sort</div><div class="tall"></div></main>`);
const STICKY_OK = STICKY_BAD.replace("top:36px", "top:61px");

// The page shows a city button; «סינון» opens a dialog with a second city field.
const dialogPage = (inside) =>
  shell(`<main><button aria-label="בחירת עיר">כל הארץ</button>
  <button id="f" onclick="document.getElementById('d').hidden=false">סינון</button>
  <div id="d" role="dialog" hidden>${inside}<button>הצגת תוצאות</button></div></main>
  <script>addEventListener('keydown',e=>{if(e.key==='Escape')document.getElementById('d').hidden=true})</script>`);
const OVERLAY_BAD = dialogPage(`<input placeholder="חיפוש עיר">`);
const OVERLAY_OK = dialogPage(`<label><input type="checkbox"> פתוח עכשיו</label>`);

// A list whose cards sit below the first screen; one version jumps to the top
// after it is shown again (the browser restores scroll first, then the page moves it).
const listPage = (resetOnLoad) =>
  shell(`<main><div style="height:700px"></div><a href="/item">כרטיס</a><div class="tall"></div></main>
  ${resetOnLoad ? "<script>addEventListener('pageshow',()=>{if(performance.getEntriesByType('navigation')[0].type==='back_forward')setTimeout(()=>scrollTo(0,0),50)})</script>" : ""}`);

let browser;
before(async () => {
  browser = await chromium.launch().catch(() => chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }));
});
after(() => browser?.close());

async function pageWith(routes) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(`${ORIGIN}/**`, (r) => {
    const body = routes[new URL(r.request().url()).pathname];
    return body ? r.fulfill({ contentType: "text/html", body }) : r.fulfill({ status: 404, body: "" });
  });
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/`);
  return page;
}

test("(a) a bar stuck under the header is found; one stuck below it is not", async () => {
  const bad = await S.stickyOverlap(await pageWith({ "/": STICKY_BAD }));
  assert.equal(bad.ran, true);
  assert.equal(bad.out.length, 1, JSON.stringify(bad.out));
  assert.match(bad.out[0].detail, /header 0–61 and producers-sticky-controls 36–84 overlap by 25px/);
  const ok = await S.stickyOverlap(await pageWith({ "/": STICKY_OK }));
  assert.deepEqual(ok.out, []);
});

test("(b) a second city field in the «סינון» dialog is found; a dialog without one is not", async () => {
  const bad = await S.overlayDuplicates(await pageWith({ "/": OVERLAY_BAD }));
  assert.deepEqual(bad.opened, ["סינון"]);
  assert.equal(bad.out.length, 1, JSON.stringify(bad.out));
  assert.match(bad.out[0].detail, /«סינון» dialog has a city control/);
  const ok = await S.overlayDuplicates(await pageWith({ "/": OVERLAY_OK }));
  assert.deepEqual(ok.opened, ["סינון"]);
  assert.deepEqual(ok.out, []);
});

test("(b) a city button whose own dialog holds the city field is not a duplicate", async () => {
  const page = shell(`<main><button id="c" aria-label="בחירת עיר" onclick="document.getElementById('d').hidden=false">בעיר שלי</button>
    <div id="d" role="dialog" hidden><input placeholder="חיפוש עיר"></div></main>
    <script>addEventListener('keydown',e=>{if(e.key==='Escape')document.getElementById('d').hidden=true})</script>`);
  const r = await S.overlayDuplicates(await pageWith({ "/": page }));
  assert.deepEqual(r.opened, ["בעיר שלי"]);
  assert.deepEqual(r.out, []);
});

test("(c) a list that jumps to the top after Back is found; one that keeps its place is not", async () => {
  const bad = await S.backKeepsPlace(await pageWith({ "/": listPage(true), "/item": shell("<main>item</main>") }));
  assert.equal(bad.ran, true);
  assert.equal(bad.out.length, 1, JSON.stringify(bad.out));
  assert.match(bad.out[0].detail, /scrollY 600 before opening \/item, 0 after Back/);
  const ok = await S.backKeepsPlace(await pageWith({ "/": listPage(false), "/item": shell("<main>item</main>") }));
  assert.equal(ok.ran, true);
  assert.deepEqual(ok.out, []);
});

test("(c) a page that undoes the sweep's own scroll is not judged", async () => {
  const jumpy = shell(`<main><div style="height:700px"></div><a href="/item">כרטיס</a><div class="tall"></div></main>
    <script>addEventListener('scroll',()=>{if(scrollY>0)setTimeout(()=>scrollTo(0,0),20)})</script>`);
  const r = await S.backKeepsPlace(await pageWith({ "/": jumpy, "/item": shell("<main>item</main>") }));
  assert.equal(r.ran, false);
  assert.deepEqual(r.out, []);
});

test("a page with no overlay, no scroll and no link is reported as not measured", async () => {
  const page = await pageWith({ "/": shell("<main>short</main>") });
  const r = await S.discoveryStates(page);
  assert.deepEqual(r.ran, { overlays: [], sticky: false, back: false });
  assert.deepEqual(r.problems, []);
});
