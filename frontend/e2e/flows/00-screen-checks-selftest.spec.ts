import { test, expect, type Page } from "./_cloudinary-stub";
import { screenChecks } from "../_screen-checks.mjs";

/**
 * MEH-3816 — self-test for `screenChecks`, the measurement the
 * screenshot-review skill runs on every captured screen. The skill reports
 * "nothing measurable found" on an empty list, so an empty list must mean
 * something: one clean page that has to come back empty, and one broken page
 * per check that has to come back naming that check. Real implementation, on
 * `page.setContent` fixtures — no server, no network.
 */

// 1×1 transparent PNG, so the clean page has an image that really loads.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function doc(body: string): string {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>בדיקה</title>
<style>body{margin:0;font:16px sans-serif;color:#1c1a17;background:#f5f0e8}
button{min-width:48px;min-height:48px;background:#2e6853;color:#fff;border:0}</style></head>
<body><main><h1>כותרת</h1>${body}</main></body></html>`;
}

async function load(page: Page, html: string) {
  await page.setContent(html, { waitUntil: "load" });
  // Every <img> settled (loaded or failed) before measuring.
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
}

const CLEAN = `<p>מחיר: ₪45 · איסוף ב-18:00</p><img src="${PNG}" alt="תמונה" width="40" height="40"><button type="button">הזמנה</button>`;

test.describe("screenChecks self-test (MEH-3816)", () => {
  test("a clean page comes back with no problems", async ({ page }) => {
    await load(page, doc(CLEAN));
    const r = await screenChecks(page, "clean");
    expect(r.problems).toEqual([]);
  });

  test("a page wider than the screen is flagged as horizontal overflow", async ({ page }) => {
    await load(page, doc(`${CLEAN}<div style="width:3000px;height:10px;background:#2e6853"></div>`));
    const r = await screenChecks(page, "overflow");
    expect(r.problems.join("\n")).toContain("Horizontal overflow");
  });

  test("a 30px button is flagged as a small tap target", async ({ page }) => {
    await load(page, doc(`${CLEAN}<button type="button" style="min-width:0;min-height:0;width:30px;height:30px">x</button>`));
    const r = await screenChecks(page, "tap");
    expect(r.problems.join("\n")).toContain("Tap target <");
  });

  test("an image that fails to load is flagged as broken", async ({ page }) => {
    await load(page, doc(`${CLEAN}<img src="data:image/png;base64,AAAA" alt="שבורה" width="40" height="40">`));
    const r = await screenChecks(page, "broken");
    expect(r.problems.join("\n")).toContain("Broken image");
  });

  test("an image with no alt is flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}<img src="${PNG}" width="40" height="40">`));
    const r = await screenChecks(page, "alt");
    expect(r.problems.join("\n")).toContain("Image without alt");
  });

  test("text ending in a literal ... is flagged as truncation", async ({ page }) => {
    await load(page, doc(`${CLEAN}<p>ועוד הרבה דברים...</p>`));
    const r = await screenChecks(page, "ellipsis");
    expect(r.problems.join("\n")).toContain("Unintentional truncation");
  });

  test("content cut by overflow:hidden is flagged as clipped", async ({ page }) => {
    await load(page, doc(`${CLEAN}<div style="width:200px;overflow:hidden"><div style="width:600px;white-space:nowrap">טקסט ארוך שנחתך בקצה הקופסה בלי שום סימן</div></div>`));
    const r = await screenChecks(page, "clip");
    expect(r.problems.join("\n")).toContain("Clipped by overflow:hidden");
  });

  test("a dialog wider than the screen is flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}<div role="dialog" aria-label="חלון" style="position:fixed;top:0;left:0;width:3000px;height:100px;background:#fff"></div>`));
    const r = await screenChecks(page, "modal");
    expect(r.problems.join("\n")).toContain("Modal exceeds viewport");
  });

  test("a fixed header painted over the top of main is flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}<header style="position:fixed;top:0;inset-inline:0;height:80px;background:#2e6853"></header>`));
    const r = await screenChecks(page, "header");
    expect(r.problems.join("\n")).toContain("Header/footer overlaps body");
  });

  test("a fixed nav running past the bottom of the screen is flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}<nav aria-label="ניווט" style="position:fixed;inset-inline:0;bottom:-40px;height:80px;background:#2e6853"></nav>`));
    const r = await screenChecks(page, "nav");
    expect(r.problems.join("\n")).toContain("Nav/tab bar cut off");
  });

  test("a loading message is reported as still loading, not as truncation", async ({ page }) => {
    await load(page, doc(`${CLEAN}<p>טעינת נתונים…</p>`));
    const all = (await screenChecks(page, "loading")).problems.join("\n");
    expect(all).toContain("Still loading");
    expect(all).not.toContain("Unintentional truncation");
  });

  test("a link inside running text is exempt from the tap floor (DESIGN.md)", async ({ page }) => {
    await load(page, doc(`${CLEAN}<p>אפשר לקרוא עוד על כך <a href="#x">כאן</a> ובעמוד העזרה של האתר.</p>`));
    const r = await screenChecks(page, "inline");
    expect(r.problems).toEqual([]);
  });

  test("a hit area widened by ::before counts at its widened size", async ({ page }) => {
    const css = `<style>.hit{position:relative;min-width:0;min-height:0;width:24px;height:24px}.hit::before{content:"";position:absolute;top:-10px;bottom:-10px;left:-10px;right:-10px}</style>`;
    await load(page, doc(`${css}${CLEAN}<button type="button" class="hit">x</button>`));
    const r = await screenChecks(page, "pseudo");
    expect(r.problems).toEqual([]);
  });

  test("the tap floor is 44px on a phone and 32px on a desktop (DESIGN.md)", async ({ page }) => {
    const btn = `<button type="button" style="min-width:0;min-height:0;width:36px;height:36px">x</button>`;
    await page.setViewportSize({ width: 390, height: 844 });
    await load(page, doc(`${CLEAN}${btn}`));
    expect((await screenChecks(page, "phone")).problems.join("\n")).toContain("Tap target < 44px");
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(`${CLEAN}${btn}`));
    expect((await screenChecks(page, "desktop")).problems).toEqual([]);
  });

  test("pale text on a light background is flagged by axe color-contrast", async ({ page }) => {
    await load(page, doc(`${CLEAN}<p style="color:#cfcfcf;background:#ffffff">טקסט חיוור</p>`));
    const r = await screenChecks(page, "contrast");
    expect(r.problems.join("\n")).toContain("axe color-contrast");
  });

  // Discovery-page checks (15/12/2026: the home page showed search twice).
  test("two search fields on one screen are flagged", async ({ page }) => {
    const box = `<input type="search" aria-label="חיפוש" style="width:200px;height:44px">`;
    await load(page, doc(`${CLEAN}${box}${box}`));
    const r = await screenChecks(page, "search-twice");
    expect(r.problems.join("\n")).toContain("Search shown twice");
    expect(r.discovery.metrics.searchFields).toBe(2);
  });

  test("the home search shape twice (text combobox, HeroSearch.jsx) is flagged", async ({ page }) => {
    const hero = `<input type="text" role="combobox" aria-expanded="false" data-testid="hero-search" placeholder="ביצים, דבש, לחם" style="width:200px;height:44px">`;
    await load(page, doc(`${CLEAN}<label>מה מחפשים?${hero}</label><label>מה מחפשים?${hero}</label>`));
    const r = await screenChecks(page, "hero-twice");
    expect(r.problems.join("\n")).toContain("Search shown twice");
  });

  test("a search field and a city picker are not two searches", async ({ page }) => {
    await load(page, doc(`${CLEAN}<input type="search" aria-label="חיפוש" style="width:200px;height:44px"><input type="text" role="combobox" aria-label="עיר" style="width:200px;height:44px">`));
    const r = await screenChecks(page, "search-and-city");
    expect(r.discovery.metrics.searchFields).toBe(1);
  });

  test("a hidden second copy (aria-hidden) and a checkbox in the search form are not counted", async ({ page }) => {
    const box = `<input type="search" aria-label="חיפוש" style="width:200px;height:44px">`;
    await load(page, doc(`${CLEAN}<div role="search">${box}<label><input type="checkbox" style="width:44px;height:44px"> טבעוני</label></div><div aria-hidden="true">${box}</div>`));
    const r = await screenChecks(page, "hidden-copy");
    expect(r.discovery.metrics.searchFields).toBe(1);
  });

  test("the same name on two cards of a list is not a repeated heading", async ({ page }) => {
    await load(page, doc(`${CLEAN}<ul><li><h3>לחם מחמצת</h3></li><li><h3>לחם מחמצת</h3></li></ul>`));
    const r = await screenChecks(page, "card-names");
    expect(r.problems).toEqual([]);
  });

  test("one search field is not flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}<input type="search" aria-label="חיפוש" style="width:200px;height:44px">`));
    const r = await screenChecks(page, "search-once");
    expect(r.problems).toEqual([]);
    expect(r.discovery.metrics.searchFields).toBe(1);
  });

  test("the same label on two controls in main is flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}<button type="button">הצגה במפה</button><p>טקסט באמצע</p><button type="button">הצגה במפה</button>`));
    const r = await screenChecks(page, "dup-label");
    expect(r.problems.join("\n")).toContain('Same label on two controls: "הצגה במפה" ×2');
  });

  test("one button per card of a list is the list, not a duplicate", async ({ page }) => {
    const card = `<li><h3>מאפייה</h3><button type="button">להזמנה</button></li>`;
    await load(page, doc(`${CLEAN}<ul>${card.replace("מאפייה", "חלב")}${card}${card.replace("מאפייה", "דבש")}</ul>`));
    const r = await screenChecks(page, "list-buttons");
    expect(r.problems).toEqual([]);
  });

  test("a label on four controls is a list (cards as plain divs), not a duplicate", async ({ page }) => {
    const card = (n: string) => `<div><h3>${n}</h3><button type="button">הוסיפו למועדפים</button></div>`;
    await load(page, doc(`${CLEAN}${["חלב", "דבש", "לחם", "ביצים"].map(card).join("")}`));
    const r = await screenChecks(page, "four-cards");
    expect(r.problems).toEqual([]);
  });

  test("a call to action repeated a screen further down is not a duplicate", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await load(page, doc(`${CLEAN}<button type="button">מצטרפים</button><div style="height:1200px"></div><button type="button">מצטרפים</button>`));
    const r = await screenChecks(page, "cta-bottom");
    expect(r.problems).toEqual([]);
  });

  test("the same heading twice in main is flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}<h2>עסקים קרובים</h2><p>א</p><h2>עסקים קרובים</h2>`));
    const r = await screenChecks(page, "dup-heading");
    expect(r.problems.join("\n")).toContain('Same heading twice: "עסקים קרובים" ×2');
  });

  test("a still page measures CLS 0, not 'not measured'", async ({ page, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move: layout-shift entries are Chromium-only
    test.skip(browserName !== "chromium", "layout-shift entries exist in Chromium only; elsewhere cls is null by design");
    await load(page, doc(CLEAN));
    const r = await screenChecks(page, "still");
    expect(r.discovery.metrics.cls).toBe(0);
  });

  test("a first screen with no control at all is flagged", async ({ page }) => {
    await load(page, doc(`<p>רק טקסט</p>`));
    const r = await screenChecks(page, "no-controls");
    expect(r.problems.join("\n")).toContain("Nothing to do in the first screen");
  });
});

// The shift below is provoked on purpose, so the suite's own load guard
// (MEH-3809, which fails any test page with CLS > 0.1) is off for this block.
test.describe("screenChecks self-test: layout shift", () => {
  test.use({ loadGuard: "off" });

  test("a block that pushes the page down after load is flagged as layout shift", async ({ page, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move: layout-shift entries are Chromium-only
    test.skip(browserName !== "chromium", "layout-shift entries exist in Chromium only; elsewhere cls is null by design");
    // A real navigation, not setContent, and the shift only after the page is
    // 700 ms old: Chromium marks shifts in the first 500 ms after setContent,
    // and on an emulated phone after load, as hadRecentInput, which CLS (and
    // this check) skips. The wait is on the page's own clock, not a budget.
    await page.goto("data:text/html;charset=utf-8," + encodeURIComponent(doc(`${CLEAN}<div id="late"></div><p style="height:600px">תוכן</p>`)));
    await page.evaluate(async () => {
      while (performance.now() < 700) await new Promise((r) => requestAnimationFrame(() => r(null)));
      (document.getElementById("late") as HTMLElement).style.height = "500px";
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    });
    const r = await screenChecks(page, "shift");
    expect(r.discovery.metrics.cls).toBeGreaterThan(0.1);
    expect(r.problems.join("\n")).toContain("Layout shift");
  });
});
