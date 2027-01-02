import { test, expect, type Page } from "./_cloudinary-stub";
import { loneButtonPlaceChecks } from "../_lone-button-check.mjs";
import { emptyStripChecks } from "../_empty-strip-check.mjs";
import { entityCardChecks } from "../_entity-card-check.mjs";
import { axeChecks, buttonGroupChecks, loneButtonChecks, navRowChecks, headingSpaceChecks, looseBetweenCardsChecks, noticeStackChecks, repeatedCardChecks, repeatedFactChecks, screenChecks, waitForLoadedState } from "../_screen-checks.mjs";
import { lineChecks } from "../_line-checks.mjs";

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

  test("a page a little too wide is flagged too: a phone zooms out to fit it", async ({ page }) => {
    const width = page.viewportSize()?.width ?? 0;
    await load(page, doc(`${CLEAN}<div style="width:${width + 200}px;height:10px;background:#2e6853"></div>`));
    const r = await screenChecks(page, "a little overflow");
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

  // 30/12 (MEH-4467): a shot 34px down the page had the header «overlapping» it by 34px.
  for (const [what, position, y, found] of [
    ["a sticky header at the top of the page is not an overlap", "sticky", 0, false],
    ["nor is it after a small scroll", "sticky", 34, false],
    ["a fixed header that hides the page's first lines is flagged", "fixed", 0, true],
    ["and it is still flagged after a small scroll", "fixed", 34, true],
  ] as const) {
    test(what, async ({ page }) => {
      const header = `<header style="position:${position};top:0;left:0;right:0;height:60px;background:#ffffff">מהמקור</header>`;
      await load(page, doc(`${CLEAN}<div style="height:3000px"></div>`).replace("<main>", `${header}<main>`));
      await page.evaluate((to) => window.scrollTo(0, to), y);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
      const lines = (await screenChecks(page, "header")).problems.join("\n");
      expect(lines.includes("Header/footer overlaps body")).toBe(found);
    });
  }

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

  test("under an open window only the window's own loading message counts", async ({ page }) => {
    const windowWith = (text: string) =>
      doc(`${CLEAN}<p>טעינת מפה…</p><div role="dialog" aria-modal="true" aria-label="סינון" style="position:fixed;inset:0;background:#fff"><p>${text}</p></div>`);
    await load(page, windowWith("תזונה"));
    expect((await screenChecks(page, "window ready")).problems.join("\n")).not.toContain("Still loading");
    await load(page, windowWith("טעינת אפשרויות…"));
    expect((await screenChecks(page, "window waiting")).problems.join("\n")).toContain('Still loading: "טעינת אפשרויות…"');
  });

  test("a link inside running text is exempt from the tap floor (DESIGN.md)", async ({ page }) => {
    await load(page, doc(`${CLEAN}<p>אפשר לקרוא עוד על כך <a href="#x">כאן</a> ובעמוד העזרה של האתר.</p>`));
    const r = await screenChecks(page, "inline");
    expect(r.problems).toEqual([]);
  });

  // MEH-4467: on /map axe's contrast rule crashed and the scan came back clean.
  test("faint text on a page with a map is found, and a rule of axe that crashes is an error", async ({ page }) => {
    const withPicture = (cls: string) =>
      doc(`${CLEAN}<div style="position:relative;height:60px;background:#fff"><img class="${cls}" alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" style="position:absolute;width:300px;height:60px;mix-blend-mode:plus-lighter"><p style="position:relative;z-index:1;background:#fff">words over the map</p></div><p style="background:#fff;color:#bbb">planted faint text</p>`);
    await load(page, withPicture("leaflet-tile"));
    expect((await axeChecks(page)).map((v) => v.id)).toContain("color-contrast");
    await load(page, withPicture("other-picture"));
    await expect(axeChecks(page)).rejects.toThrow("axe did not finish");
  });

  // MEH-4467: a clause of /terms is a <div> with words of its own.
  test("a <div> holding a sentence is running text, a <div> of controls is not", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const link = `<a href="#x">כאן</a>`;
    await load(page, doc(`${CLEAN}<div>אפשר לקרוא עוד על כך ${link} ובעמוד העזרה של האתר.</div>`));
    expect((await screenChecks(page, "clause")).problems).toEqual([]);
    await load(page, doc(`${CLEAN}<div>${link}</div>`));
    expect((await screenChecks(page, "row")).problems.join("\n")).toContain("Tap target < 44px");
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

  // MEH-4162 / MEH-4300: the card's badge pills stay at 24px on purpose.
  test("a badge pill on a business card is held to 24px, not 44 (DESIGN.md)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const pill = (h: number, strip = "card-badge-strip") =>
      `<div data-testid="${strip}"><button type="button" style="min-width:0;min-height:0;width:60px;height:${h}px">כשר</button></div>`;
    await load(page, doc(`${CLEAN}${pill(24)}`));
    expect((await screenChecks(page, "pill")).problems).toEqual([]);
    await load(page, doc(`${CLEAN}${pill(18)}`));
    expect((await screenChecks(page, "small-pill")).problems.join("\n")).toContain("Tap target <");
    await load(page, doc(`${CLEAN}${pill(24, "elsewhere")}`));
    expect((await screenChecks(page, "other-pill")).problems.join("\n")).toContain("Tap target < 44px");
  });

  test("what a finger can hit is measured, not only the box (MEH-4482)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const link = `<a href="#x" style="display:block;width:100px;height:20px">שם</a>`;
    const ok = [
      `<label style="display:flex;width:200px;height:44px"><input type="checkbox" style="width:16px;height:16px"> סימון</label>`,
      `<div class="sr-only" style="width:200px;height:200px">${link}</div>`,
      `<div data-testid="card-identity">${link}</div>`,
      `<div class="leaflet-marker-icon" style="width:30px;height:30px">${link}</div>`,
      `<style>.tap-area{position:relative}.tap-area::before{content:"";position:absolute;inset:-14px}</style><button style="width:20px;height:20px;min-width:0;min-height:0;padding:0;border:0"><span class="tap-area" style="display:block;width:20px;height:20px"></span></button>`,
      `<p>לפני שמפרסמים קוראים את <strong><a href="#x">המדריך</a></strong> ומתקנים את מה שחסר בעמוד.</p>`,
      `<ul><li><span>שולחות לגוגל רשימה של כל העמודים</span><span>(<a href="#x">Sitemap</a>)</span></li></ul>`,
    ];
    await load(page, doc(CLEAN + ok.join("")));
    expect((await screenChecks(page, "hit-ok")).problems.join("\n")).not.toContain("Tap target <");
    for (const bad of [
      `<label style="display:flex;width:200px;height:20px"><input type="checkbox" style="width:16px;height:16px"> סימון</label>`,
      `<div>${link}</div>`,
      `<div class="other-icon" style="width:30px;height:30px">${link}</div>`,
      `<button style="width:20px;height:20px;min-width:0;min-height:0;padding:0;border:0"><span style="display:block;width:20px;height:20px"></span></button>`,
      `<ul><li><span><a href="#x">שם העסק</a></span><span>פרטים ארוכים שעומדים לצד הקישור</span></li></ul>`,
      `<details><summary style="height:24px">שאלה</summary></details>`,
    ]) {
      await load(page, doc(CLEAN + bad));
      expect((await screenChecks(page, "hit-bad")).problems.join("\n"), bad).toContain("Tap target < 44px");
    }
  });

  test("the capture waits for a loading message to go, and says when it stays (MEH-4778)", async ({ page }) => {
    await load(page, doc(`${CLEAN}<p id="l">טעינת מפה…</p>`));
    expect(await waitForLoadedState(page, 300)).toBe(false);
    await page.evaluate(() => setTimeout(() => document.getElementById("l")?.remove(), 500));
    expect(await waitForLoadedState(page, 5_000)).toBe(true);
    await expect(page.locator("#l")).toHaveCount(0);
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

  test("the header's search button next to a page's own field is flagged; under an open sheet it is not", async ({ page }) => {
    const pill = `<header><button type="button" data-testid="header-search-mobile" style="width:200px;height:44px">חיפוש</button></header>`;
    const box = `<input type="search" aria-label="חיפוש בשאלות" style="width:200px;height:44px">`;
    await load(page, doc(`${pill}${CLEAN}${box}`));
    expect((await screenChecks(page, "pill-and-field")).problems.join("\n")).toContain("Search shown twice");
    await load(page, doc(`${pill}${CLEAN}<div role="dialog" aria-modal="true" aria-label="חיפוש">${box}</div>`));
    expect((await screenChecks(page, "pill-under-sheet")).problems.join("\n")).not.toContain("Search shown twice");
  });

  test("the header's search next to a filter over the page's own list is not flagged; two such filters are", async ({ page }) => {
    const pill = `<header><button type="button" data-testid="header-search" style="width:200px;height:44px">חיפוש</button></header>`;
    const filter = `<input type="search" data-testid="product-search" aria-label="חיפוש במוצרים" style="width:200px;height:44px">`;
    await load(page, doc(`${pill}${CLEAN}${filter}`));
    expect((await screenChecks(page, "pill-and-filter")).problems.join("\n")).not.toContain("Search shown twice");
    await load(page, doc(`${pill}${CLEAN}${filter}${filter}`));
    expect((await screenChecks(page, "two-filters")).problems.join("\n")).toContain("Search shown twice");
  });

  test("a search field and a city picker are not two searches", async ({ page }) => {
    await load(page, doc(`${CLEAN}<input type="search" aria-label="חיפוש" style="width:200px;height:44px"><input type="text" role="combobox" placeholder="חפשו עיר…" style="width:200px;height:44px">`));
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
    const card = `<li><h3>מאפייה</h3><button type="button" style="width:100%">להזמנה</button></li>`;
    await load(page, doc(`${CLEAN}<ul>${card.replace("מאפייה", "חלב")}${card}${card.replace("מאפייה", "דבש")}</ul>`));
    const r = await screenChecks(page, "list-buttons");
    expect(r.problems).toEqual([]);
  });

  test("a label on four controls is a list (cards as plain divs), not a duplicate", async ({ page }) => {
    const card = (n: string) => `<div><h3>${n}</h3><button type="button" style="width:100%">הוסיפו למועדפים</button></div>`;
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

  // 28/12: «מוצרים» in the tab row of a business page and again right under it.
  const tabs = '<nav aria-label="חלקי העמוד"><a href="#p" style="display:inline-block;height:48px">מוצרים</a> <a href="#a" style="display:inline-block;height:48px">אודות</a></nav>';

  test("a heading that repeats the tab right above it is flagged", async ({ page }) => {
    await load(page, doc(`${CLEAN}${tabs}<h2>מוצרים</h2>`));
    const r = await screenChecks(page, "tab-heading");
    expect(r.problems.join("\n")).toContain('Tab name repeated as heading: "מוצרים"');
  });

  test("a heading further down, or one kept for screen readers, does not repeat its tab", async ({ page }) => {
    const hidden = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)";
    await load(page, doc(`${CLEAN}${tabs}<h2 style="${hidden}">מוצרים</h2><div style="height:400px"></div><h2>אודות</h2>`));
    const r = await screenChecks(page, "tab-heading-far");
    expect(r.problems.join("\n")).not.toContain("Tab name repeated");
  });

  // 23/12: the 46px «רשימה / לוח שנה» switch beside 38px chips on /events.
  const box = (h: number, name: string, extra = "") =>
    `<button type="button" style="box-sizing:border-box;min-height:0;height:${h}px;${extra}">${name}</button>`;
  const line = (inner: string) => doc(`<p>סינון</p><div style="display:flex;align-items:center;gap:8px;position:relative">${inner}</div>`);
  const frame = (h: number) =>
    `<div role="tablist" aria-label="תצוגה" style="box-sizing:border-box;height:${h}px;border:1px solid #1c1a17;display:flex"><button type="button" role="tab" style="min-height:0">רשימה</button><button type="button" role="tab" style="min-height:0">לוח שנה</button></div>`;

  test("controls of different heights in one row are flagged, a framed switch as one box", async ({ page }) => {
    await load(page, line(`${box(48, "עיר")}${box(48, "סינון")}${frame(56)}`));
    const r = await screenChecks(page, "uneven");
    expect(r.problems.join("\n")).toContain('Uneven heights in one row: "עיר" 48px, "סינון" 48px, "תצוגה" 56px');
  });

  test("even heights, another line, and a button laid over the row are not flagged", async ({ page }) => {
    await load(page, line(`${box(48, "עיר")}${frame(48)}${box(56, "הבא", "position:absolute;inset-inline-end:0")}`).replace("</main>", `${box(60, "שמירה")}</main>`));
    const r = await screenChecks(page, "even");
    expect(r.problems.join("\n")).not.toContain("Uneven heights");
  });

  test("a clear button with a black border counts as a box", async ({ page }) => {
    await load(page, line(["48", "56"].map((h) => box(Number(h), `כפתור ${h}`, "background:transparent;color:#1c1a17;border:1px solid #000")).join("")));
    const r = await screenChecks(page, "black-border");
    expect(r.problems.join("\n")).toContain("Uneven heights in one row");
  });

  test("two columns, and a button inside a search pill, are not one row", async ({ page }) => {
    const col = (h: number, n: string) => `<div><p>טקסט</p><p>טקסט</p>${box(h, n)}</div>`;
    const pill = `<div style="border:1px solid #1c1a17;padding:4px;display:flex"><input type="text" aria-label="כתובת" style="border:0">${box(48, "שליחה")}</div>`;
    await load(page, line(`${col(48, "אחד")}${col(56, "שניים")}`).replace("</main>", `<div style="display:flex;align-items:center">${pill}${box(58, "ביטול")}</div></main>`));
    const r = await screenChecks(page, "columns");
    expect(r.problems.join("\n")).not.toContain("Uneven heights");
  });

  test("a still page measures CLS 0, not 'not measured'", async ({ page, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move: layout-shift entries are Chromium-only
    test.skip(browserName !== "chromium", "layout-shift entries exist in Chromium only; elsewhere cls is null by design");
    await load(page, doc(CLEAN));
    const r = await screenChecks(page, "still");
    expect(r.discovery.metrics.cls).toBe(0);
  });

  // Placement on a computer (16/12/2026: the business page's assistant entry
  // sat ~1.6 screens down while the side column beside it was empty).
  const twoCol = (mainExtra: string, side: string, spacer = 1100) =>
    doc(`<div style="display:grid;grid-template-columns:1fr 320px;gap:32px">
      <div><p>על העסק</p><div style="height:${spacer}px"></div>${mainExtra}</div>
      <aside>${side}</aside></div>`);
  const ASSISTANT = `<section data-testid="business-chat-prompt"><p>שאלה על העסק?</p><button type="button">שליחה</button></section>`;
  const SIDE_CARD = `<div style="height:300px"><p>יצירת קשר</p><button type="button">ווטסאפ</button></div>`;

  test("a main action below the first screen beside an empty column is flagged on a computer", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, twoCol(ASSISTANT, SIDE_CARD));
    const r = await screenChecks(page, "placement-bug");
    expect(r.problems.join("\n")).toContain("Main action below the first screen beside an empty column: assistant at y=");
    expect(r.placement.metrics.keyActions.map((a) => a.kind)).toEqual(["assistant"]);
  });

  test("a main action found by its words is flagged too, at 1024", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await load(page, twoCol(`<button type="button">להרשמה לסדנה</button>`, SIDE_CARD));
    const r = await screenChecks(page, "placement-label");
    expect(r.problems.join("\n")).toContain('"להרשמה לסדנה" at y=');
  });

  test("a side card that ends just past the fold still leaves room half a screen higher", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    // The staging business page at 1024×768 on 16/12: the contact card ends at
    // y≈792, the assistant entry starts at y≈1303.
    await load(page, twoCol(ASSISTANT, `<div style="height:800px;background:#fff;border:1px solid #ddd"><button type="button">ווטסאפ</button></div>`, 1400));
    const r = await screenChecks(page, "placement-past-fold");
    expect(r.problems.join("\n")).toContain("Main action below the first screen beside an empty column: assistant");
  });

  test("a sticky side card is measured where it sits on load", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, twoCol("", `<div style="position:sticky;top:0">${SIDE_CARD}${ASSISTANT}</div>`));
    const r = await screenChecks(page, "placement-sticky");
    expect(r.placement.metrics.keyActions.map((a) => a.kind)).toEqual(["assistant"]);
    expect(r.problems).toEqual([]);
  });

  test("the same action in the side column, in the first screen, is not flagged", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, twoCol("", `${SIDE_CARD}${ASSISTANT}`));
    const r = await screenChecks(page, "placement-clean");
    expect(r.problems).toEqual([]);
    expect(r.placement.metrics.keyActions[0].y).toBeLessThan(800);
  });

  test("a main action low in a column whose neighbour is full is not flagged", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, twoCol(ASSISTANT, `<div style="height:1400px;background:#eaf3de"><button type="button">מפה</button></div>`));
    const r = await screenChecks(page, "placement-full-side");
    expect(r.problems).toEqual([]);
    expect(r.placement.metrics.keyActions[0].sideEmptyFrom).toBeGreaterThan(800);
  });

  test("a fixed bar is skipped: it is on screen at every scroll", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    // Placed below the first screen on purpose: if fixed were not skipped,
    // it would be listed with y >= 800.
    await load(page, twoCol("", SIDE_CARD).replace("</main>", `<div style="position:fixed;top:900px;inset-inline:0">${ASSISTANT}</div></main>`));
    const r = await screenChecks(page, "placement-fixed");
    expect(r.placement.metrics.keyActions).toEqual([]);
  });

  test("a row of cards with the same action gives one warning", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const card = `<div><p>סדנה</p><button type="button">להרשמה</button></div>`;
    await load(page, twoCol(card + card + card, SIDE_CARD));
    const r = await screenChecks(page, "placement-repeat");
    expect(r.placement.metrics.keyActions).toHaveLength(3);
    expect(r.problems.filter((p) => p.includes('"להרשמה" at y='))).toHaveLength(1);
  });

  test("placement is not measured on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await load(page, twoCol(ASSISTANT, SIDE_CARD));
    const r = await screenChecks(page, "placement-phone");
    expect(r.placement.metrics.measured).toBe(false);
    expect(r.problems.join("\n")).not.toContain("Main action below");
  });

  test("shared-eligibility placement", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(`<div><article><button data-testid="site-order-cta">להזמנה עכשיו</button></article><article><button>להרשמה עכשיו</button></article></div><nav><button data-testid="join-cta">מצטרפים</button></nav><div style="opacity:0"><button data-testid="registration-open">להרשמה</button></div><article><section data-testid="contact-card"><button data-testid="site-order-cta">להזמנה</button><button>להרשמה</button></section></article>`));
    const { placement } = await screenChecks(page, "placement-shared-eligibility");
    expect(placement.metrics.keyActions.map((a) => a.kind)).toEqual(["contact"]);
  });

  test("not-grid-flex placement", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(`<div style="display:flow-root"><aside style="float:right;width:320px;height:480px">יצירת קשר</aside><div style="float:left;width:650px;height:1100px;padding-top:900px"><button data-testid="registration-open">להרשמה</button></div></div>`));
    const { placement } = await screenChecks(page, "placement-not-grid-flex");
    expect(placement.out).toHaveLength(0);
  });

  test("late-neighbor placement", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(`<div style="display:grid;grid-template-columns:650px 320px;gap:32px"><div style="padding-top:1500px"><button data-testid="registration-open">להרשמה</button></div><aside style="align-self:start;margin-top:900px;height:50px">קשר</aside></div>`));
    const { placement } = await screenChecks(page, "placement-late-neighbor");
    expect(placement.out).toHaveLength(0);
    expect(placement.metrics.keyActions[0]?.sideEmptyFrom).toBe(null);
  });

  test("empty-with-top placement", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(`<div style="display:flex;gap:32px"><div style="width:650px;padding-top:1100px"><button data-testid="registration-open">להרשמה</button></div><aside style="align-self:start;width:320px;min-height:50px;margin-top:140px"></aside></div>`));
    const { placement } = await screenChecks(page, "placement-empty-with-top");
    expect(placement.out).toHaveLength(1);
    expect(placement.metrics.keyActions[0]?.sideEmptyFrom).toBe(await page.locator("main aside").evaluate((el) => Math.round(el.getBoundingClientRect().top)));
  });

  test("scrolled-sticky placement", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(`<div style="height:200px"></div><section style="position:sticky;top:0" data-testid="contact-card"><button>קשר</button></section><div style="height:1500px"></div>`));
    await page.evaluate(() => window.scrollTo(0, 400));
    expect(await page.evaluate(() => window.scrollY)).toBe(400);
    const { placement } = await screenChecks(page, "placement-scrolled-sticky");
    expect(placement.metrics.keyActions.map((a) => a.kind)).toEqual([]);
    expect(placement.metrics.measured).toBe(false);
  });

  test("unscrolled-sticky placement", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(`<div style="height:200px"></div><section style="position:sticky;top:0" data-testid="contact-card"><button>קשר</button></section><div style="height:1500px"></div>`));
    const { placement } = await screenChecks(page, "placement-unscrolled-sticky");
    expect(placement.metrics.keyActions.map((a) => a.kind)).toEqual(["contact"]);
    expect(placement.metrics.measured).toBe(true);
  });

  // The strip of 23/12: a label over one number is a line longer than its neighbours'.
  const strip = (align: string) => `<div style="display:flex;align-items:${align}">
    <div style="width:90px"><p style="margin:0">קליקים על טלפון ואתר</p><p style="margin:0;font-size:24px">28</p></div>
    <div style="width:90px"><p style="margin:0">דירוג</p><div><p style="margin:0;font-size:24px">4.7</p></div></div></div>`;

  test("numbers side by side at different heights are flagged; on one line they are not", async ({ page }) => {
    await load(page, doc(`${CLEAN}${strip("flex-start")}`));
    const bad = await screenChecks(page, "number-row-off");
    expect(bad.numberRows.metrics.numbers).toBe(2);
    expect(bad.problems.join("\n")).toContain("Numbers side by side not on one line");
    await load(page, doc(`${CLEAN}${strip("flex-end")}`));
    const good = await screenChecks(page, "number-row-on");
    expect(good.numberRows.metrics.numbers).toBe(2);
    expect(good.problems).toEqual([]);
  });

  // The search cards of 24/12: «הוספה» alone under a price line with room for it.
  const cards = (priceRow: (i: number) => string) => `<div style="display:grid;gap:16px">${[1, 2]
    .map((i) => `<article class="card" style="padding:12px;border:1px solid #ccc"><p style="margin:0">מוצר ${i}</p>${priceRow(i)}</article>`)
    .join("")}</div>`;
  const add = (i: number, width: string) => `<button aria-label="הוספה מוצר ${i}" style="width:${width};height:44px">הוספה</button>`;

  test("a small button alone on a row, card after card, is flagged; beside the price, wide, in one card or in a page section it is not", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await load(page, doc(cards((i) => `<p style="margin:0">₪ 2${i}</p>${add(i, "65px")}`)));
    const bad = await loneButtonChecks(page);
    expect(bad.metrics).toEqual({ measured: true, controls: 2 });
    expect(bad.out).toHaveLength(1);
    expect(bad.out[0].detail).toContain("in 2 cards");
    expect((await screenChecks(page, "lone-button")).problems.join("\n")).toContain("Small button alone on a row, card after card");

    const clean = [
      cards((i) => `<div style="display:flex;justify-content:space-between;align-items:center"><span>₪ 2${i}</span>${add(i, "65px")}</div>`),
      cards((i) => `<p style="margin:0">₪ 2${i}</p>${add(i, "100%")}`),
      cards((i) => `<p style="margin:0">₪ 2${i}</p>${i === 1 ? add(i, "65px") : ""}`),
    ];
    for (const html of clean) {
      await load(page, doc(html));
      const good = await loneButtonChecks(page);
      expect(good.metrics.controls, html).toBeGreaterThan(0);
      expect(good.out, html).toEqual([]);
    }
    // Two page sections with one class are not two cards, and a dialog is left out.
    for (const html of [
      cards((i) => `<p style="margin:0">₪ 2${i}</p>${add(i, "65px")}`).replaceAll("article", "section"),
      `<div role="dialog">${cards((i) => `<p style="margin:0">₪ 2${i}</p>${add(i, "65px")}`)}</div>`,
    ]) {
      await load(page, doc(html));
      expect(await loneButtonChecks(page), html).toEqual({ out: [], metrics: { measured: true, controls: 0 } });
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await load(page, doc(cards((i) => `<p style="margin:0">₪ 2${i}</p>${add(i, "65px")}`)));
    expect((await loneButtonChecks(page)).metrics.measured).toBe(false);
  });

  // The dashboard tabs of 26/12: «צפייה בחנות» with its own padding, the assistant in green.
  test("a name in a row of tabs with its own size, colour or spacing is flagged; an even row is not", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const tab = (text: string, style = "", attrs = "") => `<a href="#" ${attrs} style="padding:12px 16px;font-size:14px;color:#4b4840;${style}">${text}</a>`;
    const row = (last: string, tag = "nav") => `<${tag} style="display:flex">${tab("סקירה", "color:#2e6853;font-weight:700", 'aria-current="page"')}${tab("עריכה")}${tab("הזמנות")}${tab("כלים")}${last}</${tag}>`;
    const details = async (html: string) => {
      await load(page, doc(html));
      const r = await navRowChecks(page);
      expect(r.metrics.names, html).toBeGreaterThan(3);
      return r.out.map((f) => f.detail).join("\n");
    };
    expect(await details(row(tab("צפייה בחנות", "padding:12px 8px")))).toContain('"צפייה בחנות" space beside the words 8, the others 16');
    expect(await details(row(tab("העוזרת", "color:#2e6853")))).toContain('"העוזרת" colour');
    expect(await details(row(tab("העוזרת", "font-size:18px")))).toContain('"העוזרת" text size 18');
    expect((await screenChecks(page, "nav-row")).problems.join("\n")).toContain("One name in a row of tabs or links looks different");

    expect(await details(row(tab("צפייה בחנות")))).toBe("");
    // The phone's bottom bar: equal widths, so a short word has more space beside it.
    expect(await details(`<nav style="display:grid;grid-template-columns:repeat(4,1fr)">${["חיפוש", "מפה", "עגלה", "התחברות לחשבון"].map((t) => tab(t, "text-align:center")).join("")}</nav>`)).toBe("");
    // A boxed call to action, and a row broken into two lines of one look.
    expect(await details(row(`<a href="#" style="padding:12px 24px;background:#2e6853;color:#fff">הצטרפות</a>`))).toBe("");
    await load(page, doc(row(tab("צפייה בחנות", "padding:12px 8px"), "div")));
    expect(await navRowChecks(page)).toEqual({ out: [], metrics: { names: 0 } });
  });

  // The order card of 25/12: a filled WhatsApp button over an outlined one, from two components.
  const orderCard = (inner: string) => `<div style="border:1px solid #ccc;padding:16px;width:340px">${inner}</div>`;
  const btn = (text: string, width: string, look: "filled" | "outlined", height = 48) =>
    `<div style="margin-top:12px"><button style="width:${width};height:${height}px;border:1px solid #2e6853;${look === "filled" ? "background:#2e6853;color:#fff" : "background:#fff;color:#1a1a1a"}">${text}</button></div>`;

  test("buttons one under the other in one card: different sizes or two filled ones are flagged, a matching pair is not", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const names = async (html: string) => {
      await load(page, doc(html));
      const r = await buttonGroupChecks(page);
      expect(r.metrics.buttons, html).toBeGreaterThan(1);
      return r.out.map((f) => f.checkName);
    };
    const SIZE = "Buttons one under the other, not one size";
    const FILLED = "Two filled buttons in one card";
    expect(await names(orderCard(btn("שליחת הודעה", "220px", "filled") + btn("קבלת עדכונים", "160px", "outlined")))).toEqual([SIZE]);
    expect(await names(orderCard(btn("שליחת הודעה", "100%", "filled", 48) + btn("קבלת עדכונים", "100%", "outlined", 60)))).toEqual([SIZE]);
    expect(await names(orderCard(btn("שליחת הודעה", "100%", "filled") + btn("קבלת עדכונים", "100%", "filled")))).toEqual([FILLED]);

    expect(await names(orderCard(btn("שליחת הודעה", "100%", "outlined") + btn("קבלת עדכונים", "100%", "outlined")))).toEqual([]);
    expect(await names(orderCard(btn("שמירה", "100%", "filled") + btn("ביטול", "100%", "outlined")))).toEqual([]);
    // Two cards, each with its own filled button; and a button far under the first.
    expect(await names(orderCard(btn("הזמנה", "220px", "filled") + "<p>טקסט</p>") + orderCard(btn("הרשמה", "160px", "filled") + "<p>טקסט</p>"))).toEqual([]);
    expect(await names(orderCard(btn("שליחת הודעה", "220px", "filled") + `<div style="height:60px"></div>` + btn("עוד", "90px", "outlined")))).toEqual([]);

    // The name request of 25/12: «נסו שוב» with a shape of its own above the send button; as text in the message it is not one of a pair.
    expect(await names(orderCard(`<p>לא נטען</p>` + btn("נסו שוב", "80px", "outlined") + btn("שליחת בקשה", "190px", "filled")))).toEqual([SIZE]);
    const inMessage = `<div style="border:1px solid #fcc"><p>לא נטען</p><button style="border:1px solid transparent;background:none;height:44px">נסו שוב</button></div>`;
    expect(await names(orderCard(inMessage + btn("שליחת בקשה", "100%", "filled") + btn("ביטול", "100%", "outlined")))).toEqual([]);
    // Suggestion chips that wrap, and a date field above its save button.
    const chips = ["מתי פתוח?", "יש משלוחים?", "מה חדש?"].map((t, i) => `<button style="width:${250 - i * 50}px;height:44px;border:1px solid #ccc">${t}</button>`).join("");
    expect(await names(orderCard(`<div style="display:flex;flex-wrap:wrap;gap:8px">${chips}</div>` + btn("שמירה", "100%", "filled") + btn("ביטול", "100%", "outlined")))).toEqual([]);
    expect(await names(orderCard(`<button aria-haspopup="dialog" style="width:100%;height:44px;border:1px solid #ccc">בחירת תאריך</button>` + btn("שמירה", "90px", "filled") + `<div style="height:60px"></div>` + btn("עוד", "90px", "outlined")))).toEqual([]);

    // On the page itself, with no card around: sizes are compared, two filled ones are not (a page may have two parts).
    expect(await names(`<section>${btn("ביטול ההרשמה", "300px", "filled")}${btn("לדף האירוע", "140px", "outlined")}</section>`)).toEqual([SIZE]);
    expect(await names(`<section>${btn("ביטול ההרשמה", "100%", "filled")}${btn("לדף האירוע", "100%", "filled")}</section>`)).toEqual([]);
    // One button in each column, not one under the other.
    expect(await names(`<div style="display:flex;gap:16px"><div>${btn("הזמנה", "120px", "filled")}</div><div style="padding-top:70px">${btn("עוד", "60px", "outlined")}</div></div>`)).toEqual([]);

    // A round icon button over a wide one: its width is the icon's, not a word's.
    const round = `<div style="margin-top:12px"><button style="width:44px;height:44px;border:1px solid #2e6853">עוד<svg width="20" height="20"></svg></button></div>`;
    expect(await names(orderCard(btn("אישור", "220px", "filled") + btn("דחייה", "220px", "outlined") + round))).toEqual([]);
    expect(await names(orderCard(btn("אישור", "220px", "filled") + btn("עוד", "44px", "outlined")))).toEqual([SIZE]);

    await load(page, doc(orderCard(btn("שליחת הודעה", "220px", "filled") + btn("קבלת עדכונים", "160px", "outlined"))));
    expect((await screenChecks(page, "button-group")).problems.join("\n")).toContain(SIZE);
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

/** MEH-4467 (Sapir 26/12: «למה כתוב פעמיים 3 ישוביים»). */
test.describe("repeatedFactChecks self-test (MEH-4467)", () => {
  const SUMMARY = "<p>ל־3 יישובים</p>";
  for (const [what, body, found] of [
    ["a count in a row's summary and in its button is said twice", `<section>${SUMMARY}<button>לכל אזורי המשלוח (3 יישובים)</button></section>`, 1],
    ["\"שני\" and \"2\" are the same number", "<section><p>לשני יישובים</p><p>2 יישובים</p></section>", 1],
    ["the noun with and without \"ה\" is the same", "<section><p>6 ביקורות</p><p>כל 6 הביקורות כאן</p></section>", 1],
    ["two cards may say the same", "<ul><li><p>3 מוצרים</p></li><li><p>3 מוצרים</p></li></ul>", 0],
    ["the same number of something else", `<section>${SUMMARY}<p>3 מוצרים</p></section>`, 0],
    ["a weekday is not a number", "<section><p>יום שני 28.12</p><p>ימי שני ושלישי</p></section>", 0],
    ["nor is a weekday before its hours", "<section><p>משלוח ביום שני בשעות 10:00</p><p>איסוף ביום שני בשעות 12:00</p></section>", 0],
    ["a pickup day above the dated line that names it (Sapir 27/12)", "<section><p>איסוף ביום חמישי</p><p>האיסוף הבא: יום חמישי 31.12</p></section>", 1],
    ["the day in the point's name and in the dated line", "<section><p>נקודת איסוף באבן יהודה · יום חמישי</p><p>האיסוף הבא: יום חמישי 31.12</p></section>", 1],
    ["the same with a name that does not say \"איסוף\"", "<section><p>דוכן השוק · יום חמישי</p><p>האיסוף הבא: יום חמישי 31.12</p></section>", 1],
    ["the last day to order is not the pickup day", "<section><p>איסוף ביום שלישי · הזמנות עד יום רביעי 15:00</p><p>האיסוף הבא: יום רביעי 30.12</p></section>", 0],
    ["a town twice in one line", "<section><p><span>נקודת איסוף באבן יהודה</span><span> · אבן יהודה</span></p></section>", 1],
    ["a town inside a longer town's name", "<section><p>דוכן בגן יבנה · יבנה</p></section>", 0],
    ["two words that only share letters", "<section><p>עכוז · עכו</p><p>דוכן השוק · חיפה</p></section>", 0],
    ["several pickup days above the next one", "<section><p>איסוף בימים שלישי וחמישי</p><p>האיסוף הבא: יום חמישי 31.12</p></section>", 0],
    ["a pickup and a delivery on the same day", "<section><p>האיסוף הבא: יום חמישי 31.12</p><p>המשלוח הבא: יום חמישי 31.12</p></section>", 0],
    ["a \"show all\" button names what it opens", "<section><p>6 ביקורות</p><button>הצגת כל 6 הביקורות</button></section>", 0],
    ["a number and its noun in two spans are one text", "<section><p><b>3</b> <span>יישובים</span></p><p>ל־3 יישובים</p></section>", 1],
    ["words that are not painted do not count", `<section>${SUMMARY}<p style="display:none">3 יישובים</p></section>`, 0],
    ["a length of time may be the same twice", "<section><p>הכנה: 3 ימים</p><p>משלוח: 3 ימים</p></section>", 0],
  ] as const) {
    test(what, async ({ page }) => {
      await load(page, doc(body));
      const r = await repeatedFactChecks(page);
      expect(r.out.map((f) => f.detail)).toHaveLength(found);
    });
  }

  test("screenChecks lists it", async ({ page }) => {
    await load(page, doc(`${CLEAN}<section>${SUMMARY}<p>משלוח ל-3 יישובים</p></section>`));
    expect((await screenChecks(page, "facts")).problems.join("\n")).toContain("Same fact twice");
  });
});

/** Sapir 29/12, the empty cart: «אתה רואה כאן כפילויות?». */
test.describe("repeatedCardChecks self-test (MEH-4467)", () => {
  const card = (n: number, line = "", town = `עיר ${n}`) =>
    `<div data-card-action-surface=""><a href="https://x.test/b${n}"><p>עסק ${n}</p><p data-card-place="">${town}</p>${line && `<p>${line}</p>`}</a></div>`;
  const row = (title: string, cards: string[]) => `<section><h2>${title}</h2><div>${cards.join("")}</div></section>`;
  const three = [1, 2, 3];
  for (const [what, body, found] of [
    ["the same businesses in two rows", row("צפית לאחרונה", three.map((n) => card(n))) + row("עוד", three.map((n) => card(n))), 3],
    ["one business in two rows", row("צפית לאחרונה", [1, 2, 3].map((n) => card(n))) + row("עוד", [3, 4, 5].map((n) => card(n))), 1],
    ["different businesses", row("צפית לאחרונה", three.map((n) => card(n))) + row("עוד", [4, 5, 6].map((n) => card(n))), 0],
    ["one business on its own in a second row", row("צפית לאחרונה", three.map((n) => card(n))) + row("הכירו", [card(3)]), 1],
    ["a shelf beside the page's own list", `<section><h2>הכול</h2><div data-card-grid="">${three.map((n) => card(n)).join("")}</div></section>` + row("עוד", three.map((n) => card(n))), 0],
    ["a short line on every card", row("עוד", three.map((n) => card(n, "חנות"))), 1],
    ["a line on two of three cards", row("עוד", [card(1, "חנות"), card(2, "חנות"), card(3)]), 0],
    ["two cards are not a row", row("עוד", [card(1, "חנות"), card(2, "חנות")]), 0],
    ["the same town", row("עוד", three.map((n) => card(n, "", "חיפה"))), 0],
  ] as const) {
    test(what, async ({ page }) => {
      await load(page, doc(body));
      const r = await repeatedCardChecks(page);
      expect(r.metrics.cards, "no card was read").toBeGreaterThan(0);
      expect(r.out.map((f) => f.detail)).toHaveLength(found);
    });
  }

  test("screenChecks lists it", async ({ page }) => {
    await load(page, doc(CLEAN + row("עוד", three.map((n) => card(n, "חנות")))));
    expect((await screenChecks(page, "cards")).problems.join("\n")).toContain("Same line on every card");
  });
});

/** Sapir 27/12: «למה עכשיו בעונה צמוד». */
test.describe("headingSpaceChecks self-test", () => {
  const BAND = '<div style="background:#2e6853;height:120px"></div>';
  const CARDS = '<div style="background:#ffffff;height:120px;border:1px solid #999999">כרטיס</div>';
  const head = (above: number, below: number, text = "עכשיו בעונה") => `<h2 style="margin:${above}px 0 ${below}px;line-height:1.2">${text}</h2>`;
  /** Tailwind's `sr-only`. */
  const unseen = (body: string) => `<div style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">${body}</div>`;
  for (const [what, body, found] of [
    ["a heading 4px under a colour band, 32px over its cards", `${BAND}${head(4, 32)}${CARDS}`, 1],
    ["the same heading with 48px over it", `${BAND}${head(48, 32)}${CARDS}`, 0],
    ["tight on both sides, nearer to its own content", `${BAND}${head(16, 4)}${CARDS}`, 0],
    ["an eyebrow over the heading does not hide it", `${BAND}<p style="margin:2px 0 0;font-size:12px;line-height:16px">פסח</p>${head(2, 32)}${CARDS}`, 1],
    ["a paragraph between the band and the heading", `${BAND}<p style="margin:0 0 20px">פסקה</p>${head(4, 32)}${CARDS}`, 0],
    ["a section of the page's own colour is not a block", `<div style="height:120px"></div>${head(4, 32)}${CARDS}`, 0],
    ["a card's heading is not measured from the card before it", `${CARDS}<div style="background:#eeeeee;padding:4px">${head(0, 32)}<p>תוכן</p></div>`, 0],
    ["a heading for screen readers only", `${BAND}<h2 style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">רשימת בתי העסק</h2><div style="height:60px"></div>${CARDS}`, 0],
    ["the name on a card in a list", `<ul><li><div style="background:#dddddd;height:80px"></div>${head(4, 32, "דבש")}<p>תוכן</p></li></ul>`, 0],
    ["a heading for a screen reader only", `${BAND}${unseen(head(4, 32))}<div style="height:120px"></div>${CARDS}`, 0],
    ["a heading named for a screen reader, but drawn", `${BAND}${head(4, 32).replace("<h2", '<h2 class="sr-only"')}${CARDS}`, 1],
    ["a heading under words for a screen reader", `${BAND}${unseen("<p>רשימה</p>")}${head(4, 32)}${CARDS}`, 1],
    ["a heading for screen readers only, 32px over the cards", `${BAND}<h2 style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap;margin:-1px">רשימת בתי העסק</h2><div style="height:32px"></div>${CARDS}`, 0],
    ["a heading in a closed details", `${BAND}<details><summary>פתיחה</summary>${head(4, 32)}${CARDS}</details>`, 0],
  ] as const) {
    test(what, async ({ page }) => {
      await load(page, doc(body));
      expect((await headingSpaceChecks(page)).out).toHaveLength(found);
    });
  }

  test("screenChecks lists it", async ({ page }) => {
    await load(page, doc(`${CLEAN}${BAND}${head(4, 32)}${CARDS}`));
    expect((await screenChecks(page, "heading")).problems.join("\n")).toContain("Heading pressed under the block above it");
  });
});

/** Sapir 31/12: «יש עוד מקומות שכדאי לתקן», in the whole site. */
test.describe("lineChecks self-test (MEH-4821)", () => {
  const DOT = "Lone dot at the edge of a row";
  const TITLE = "Line repeats the title above it";
  const row = (width: number, dot = "<span>·</span>") => `<p style="display:flex;flex-wrap:wrap;gap:4px;width:${width}px"><span style="width:90px">שוק גלם</span>${dot}<span style="width:90px">חיפה</span></p>`;
  // What components/ui/DotFacts.jsx draws: the dot in the room before its fact, clipped at a row's start.
  const fact = (text: string, dot = "") => `<span style="position:relative;padding-inline-start:12px;width:90px">${dot}${text}</span>`;
  const dotLine = (width: number) => `<p style="width:${width}px"><span style="display:block;overflow-x:clip"><span style="display:flex;flex-wrap:wrap;margin-inline-start:-12px">${fact("שוק גלם")}${fact("חיפה", '<span style="position:absolute;inset-inline-start:0;width:12px;text-align:center"> · </span>')}</span></span></p>`;
  const card = (line: string) => `<ul><li><h3>סדנת קומבוצ'ה</h3>${line}</li></ul>`;
  for (const [what, body, found] of [
    ["a dot between two facts on one row", row(300), []],
    ["the second fact fell, the dot ends the row", row(110), [DOT]],
    ["the dot fell with the second fact and starts its row", row(110, "").replace("<span style=\"width:90px\">חיפה", "<span style=\"width:90px\">· חיפה"), [DOT]],
    ["a plain sentence that breaks right after its dot", '<p style="width:80px">שוק גלם · חיפה</p>', [DOT]],
    ["DotFacts on one row", dotLine(300), []],
    ["DotFacts over two rows: the dot is clipped", dotLine(110), []],
    ["a dot typed as a bullet", '<p style="white-space:pre-line">מוצרים\n· חלה\n· עוגה</p><p>· דבש</p>', []],
    ["a line of a card that says its title again", card("<p>סדנת קומבוצ'ה.</p>"), [TITLE]],
    ["a line that says more than the title", card("<p>סדנת קומבוצ'ה, בתיאום מראש</p>"), []],
    ["the title of another card", `${card("<p>טעימות</p>")}${card("<p>טעימות</p>")}`, []],
    ["a name plate in place of a photo", card("<div aria-hidden=\"true\"><span>סדנת קומבוצ'ה</span></div>"), []],
    ["a repeat that is not painted", card("<p style=\"display:none\">סדנת קומבוצ'ה</p>"), []],
  ] as const) {
    test(what, async ({ page }) => {
      await load(page, doc(body));
      expect((await lineChecks(page)).out.map((f) => f.checkName)).toEqual(found);
    });
  }

  test("screenChecks lists it", async ({ page }) => {
    await load(page, doc(`${CLEAN}${row(110)}`));
    expect((await screenChecks(page, "line")).problems.join("\n")).toContain(DOT);
  });
});

/** Sapir 30/12: is there a rule for when a button stands at the side and when in the middle. */
test.describe("loneButtonPlaceChecks self-test", () => {
  const WIDE = "Main button alone, not full width on a phone";
  const SIDE = "Button alone, not on the side of its text";
  const main = (css = "") => `<button style="background:#2e6853;color:#fff;border-radius:24px;border:0;min-height:44px;padding:0 20px;${css}">שמירה</button>`;
  const text = (css = "") => `<button style="background:none;border:0;min-height:44px;padding:0;${css}">הוסיפו אירוע</button>`;
  const card = (body: string, css = "") => `<div style="padding:16px;${css}"><p style="margin:0 0 12px">פרטים של העסק</p>${body}</div>`;
  const centred = (body: string) => `<div style="display:flex;justify-content:center">${body}</div>`;
  const CASES: [string, number, string, string[]][] = [
    ["a short main button on a phone", 390, card(main()), [WIDE]],
    ["the same button full width", 390, card(main("width:100%")), []],
    ["the same short button on a computer", 1280, card(main()), []],
    ["a centred button under text at the side, on a computer", 1280, card(centred(main())), [SIDE]],
    ["a centred text button under text at the side", 390, card(centred(text())), [SIDE]],
    ["a text button at the side of its text", 390, card(text()), []],
    ["a centred button under centred text", 1280, card(centred(main()), "text-align:center"), []],
    ["a button at the side under centred text", 1280, card(`<div style="text-align:start">${main()}</div>`, "text-align:center"), [SIDE]],
    ["\"show more\" in the middle of a list", 390, card(centred(text().replace("<button", "<button data-show-more"))), []],
    ["two buttons in a row", 390, card(`<div style="display:flex;gap:8px">${main()}${text()}</div>`), []],
    ["a button beside its text", 390, `<div style="display:flex;gap:8px;padding:16px"><p>פרטים</p>${main()}</div>`, []],
  ];
  for (const [what, width, body, found] of CASES) {
    test(`${what}: ${found.length ? "flagged" : "clean"}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await load(page, doc(body));
      expect((await loneButtonPlaceChecks(page)).out.map((f) => f.checkName)).toEqual(found);
    });
  }

  test("screenChecks reports it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await load(page, doc(card(main())));
    expect((await screenChecks(page, "lone-place")).problems.join("\n")).toContain(WIDE);
  });
});

/** Sapir 29/12: «למה יש את הרווח הזה». */
test.describe("emptyStripChecks self-test", () => {
  const band = (colour = "#2e6853") => `<div style="background:${colour};color:#fff;height:120px">פס</div>`;
  const space = (px: number, inside = "") => `<div style="height:${px}px">${inside}</div>`;
  for (const [what, body, found] of [
    ["48px of the page's colour between two green bands", `${band()}${space(48)}${band()}`, 1],
    ["the same strip with a 1px marker in it", `${band()}<div aria-hidden="true" style="height:1px"></div>${space(47)}${band()}`, 1],
    ["the bands touch", `${band()}${band()}`, 0],
    ["a heading stands between them", `${band()}${space(80, "<h2>מפה</h2>")}${band()}`, 0],
    ["two bands of different colours", `${band()}${space(48)}${band("#1c1a17")}`, 0],
    ["one band and the page's end", `${band()}${space(48)}`, 0],
  ] as const) {
    test(what, async ({ page }) => {
      await load(page, doc(body));
      expect((await emptyStripChecks(page)).out).toHaveLength(found);
    });
  }

  test("screenChecks lists it", async ({ page }) => {
    await load(page, doc(`${CLEAN}${band()}${space(48)}${band()}`));
    expect((await screenChecks(page, "strip")).problems.join("\n")).toContain("Empty strip between two bands of one colour");
  });
});

/** Sapir 31/12: the business's row looked different on every page. */
test.describe("entityCardChecks self-test", () => {
  const shop = (size: number) => `<div data-business-link style="display:flex"><span style="width:${size}px;height:${size}px;background:#ddd"></span><b>מאפייה</b></div>`;
  const part = (css: string) => `margin:0 16px;padding:16px;background:#fff;${css}`;
  const sheet = ({ over = 44, logo = 44, gap = 0, side = 16, line = "dashed", first = "", ticket = true } = {}) =>
    `<div data-entity-photo style="height:210px;background:#333"></div>
     <div data-entity-head="over-photo" data-testid="x-head" style="position:relative;${part(`margin-top:-${over}px`)}">${first}<h1 style="margin:0">סדנת לחם</h1>${shop(logo)}</div>
     ${ticket ? `<div data-entity-ticket style="${part(`margin:${gap}px ${side}px 0`)}"><div data-testid="ticket-stub" style="border-top:2px ${line} #a85">220</div></div>` : ""}`;
  const CASES: [string, string, string | null][] = [
    ["the card in its shape", sheet(), null],
    ["a head with no ticket (a recipe)", sheet({ ticket: false }), null],
    ["a card under the photo", sheet({ over: 0 }), "covers 0px"],
    ["a smaller picture of the business", sheet({ logo: 32 }), "is 32px"],
    ["two cards with a gap", sheet({ gap: 12 }), "12px between"],
    ["halves of two widths", sheet({ side: 8 }), "not one width"],
    ["a plain line before the price", sheet({ line: "solid" }), "no dashed line"],
    ["the business above the title", sheet().replace(/(<h1.*<\/h1>)(<div data-business-link.*?<\/div>)/, "$2$1"), "above the title"],
  ];
  for (const [what, body, found] of CASES) {
    test(`${what}: ${found ?? "clean"}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await load(page, doc(body));
      const { out, metrics } = await entityCardChecks(page);
      expect(metrics.heads).toBe(1);
      expect(out.map((f) => f.detail).join()).toEqual(found ? expect.stringContaining(found) : "");
    });
  }
});

/** Sapir 30/12, the order page: «החלק הזה נראה לא קשור». */
test.describe("looseBetweenCardsChecks self-test", () => {
  const card = (text: string) => `<div style="background:#ffffff;border:1px solid #999999;border-radius:12px;min-height:80px;padding:16px">${text}</div>`;
  const LOOSE = "<div><p>פרטי המוכר</p></div>";
  for (const [what, body, found] of [
    ["a line between two cards", `<div>${card("בית העסק")}${LOOSE}${card("עזרה")}</div>`, 1],
    ["two loose parts in a row are two findings", `<div>${card("בית העסק")}${LOOSE}<button>לבטל</button>${card("עזרה")}</div>`, 2],
    ["the same line inside the card", `<div>${card(`בית העסק${LOOSE}`)}${card("עזרה")}</div>`, 0],
    ["a section with its own heading", `<div>${card("בית העסק")}<div><h2>עזרה</h2><p>כתבו לנו</p></div>${card("עזרה")}</div>`, 0],
    ["an opening line above the first card", `<div>${LOOSE}${card("בית העסק")}${card("עזרה")}</div>`, 0],
    ["a line after the last card", `<div>${card("בית העסק")}${card("עזרה")}${LOOSE}</div>`, 0],
    ["a caption close under its photo", `<div>${card("תמונה")}<p style="margin:6px 0 40px">בתמונה: משק</p>${card("שאלות")}</div>`, 0],
    ["a closed fold, too low to be a card", `<div>${card("מדריך")}<details style="border:1px solid #999999;border-radius:12px"><summary>דוגמה</summary>ריבה</details>${card("מחשבון")}</div>`, 0],
    ["a band with its own ground", `<div>${card("קבוצה")}<div style="background:#ede4d0"><p>כמה זה עולה?</p></div>${card("שאלות")}</div>`, 0],
    ["three columns side by side", `<div style="display:flex">${card("א")}<div>ועוד</div>${card("ב")}</div>`, 0],
  ] as const) {
    test(what, async ({ page }) => {
      await load(page, doc(body));
      expect((await looseBetweenCardsChecks(page)).out).toHaveLength(found);
    });
  }

  test("screenChecks lists it", async ({ page }) => {
    await load(page, doc(`${CLEAN}<div>${card("בית העסק")}${LOOSE}${card("עזרה")}</div>`));
    expect((await screenChecks(page, "loose")).problems.join("\n")).toContain("Loose between two cards");
  });
});

test.describe("noticeStackChecks self-test", () => {
  const box = (words: string, style = "", inside = "") =>
    `<div style="background:#e8f2de;border:1px solid #9fc3b4;padding:12px;margin:0 0 16px;${style}">${words}${inside}</div>`;
  const ACCOUNT = box("אתם מחוברים עם dana@example.com");
  const FILLED = box("מילאנו עבורכם את פרטי העסק", "color:#2e6853");
  for (const [what, body, found] of [
    ["two notices 16px apart", `${ACCOUNT}${FILLED}`, 1],
    ["one notice", ACCOUNT, 0],
    ["two notices with a step title between them", `${ACCOUNT}<h2>פרטי העסק</h2>${FILLED}`, 0],
    ["two notices far apart", `${ACCOUNT}<div style="height:1px;margin-top:60px"></div>${FILLED}`, 0],
    ["a green one and a yellow one say different things", `${ACCOUNT}${box("העמוד מחכה לאישור", "background:#fdf3d8")}`, 0],
    ["a list of three alike", `${ACCOUNT}${ACCOUNT}${ACCOUNT}`, 0],
    ["white cards", `${box("כרטיס", "background:#ffffff")}${box("כרטיס", "background:#ffffff")}`, 0],
    ["a box with a field in it", `${ACCOUNT}${box("עיר", "", '<input aria-label="עיר">')}`, 0],
  ] as const) {
    test(what, async ({ page }) => {
      await load(page, doc(body));
      expect((await noticeStackChecks(page)).out).toHaveLength(found);
    });
  }

  test("screenChecks lists it", async ({ page }) => {
    await load(page, doc(`${CLEAN}${ACCOUNT}${FILLED}`));
    expect((await screenChecks(page, "notices")).problems.join("\n")).toContain("Two message boxes one under the other");
  });
});
