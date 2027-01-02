/**
 * Self-test for _state-checks.ts: proves each check discriminates, with
 * page.setContent pages (no app, no network). Why it exists: two bugs reached
 * Sapir's phone because checks only read the first frame (a duplicate city
 * combobox inside the open «סינון» sheet; a sticky rail sliding under the
 * sticky header after a scroll). Sapir 15/12, MEH-3080.
 * Uses @playwright/test directly: this spec must not be watched by the
 * fixture it tests.
 */
import { test, expect } from "@playwright/test";
import { pinnedOverlap, dialogDuplicates, openMenuCovered, stateChecksInitScript } from "./_state-checks";

const bars = (secondTop: number) => `
  <style>.b{position:fixed;left:0;right:0;height:60px;background:#ccc}</style>
  <div class="b" id="h" style="top:0">header</div>
  <div class="b" id="rail" style="top:${secondTop}px">rail</div>`;

test.describe("pinnedOverlap", () => {
  test("two fixed bars overlapping by 25px are reported", async ({ page }) => {
    await page.setContent(bars(36));
    const out = await page.evaluate(pinnedOverlap);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("div#h");
    expect(out[0]).toContain("div#rail");
  });

  test("the same bars apart are not reported", async ({ page }) => {
    await page.setContent(bars(61));
    expect(await page.evaluate(pinnedOverlap)).toEqual([]);
  });

  test("a full-viewport scrim (a modal backdrop) is not a bar", async ({ page }) => {
    await page.setContent(bars(61) + `<div id="scrim" style="position:fixed;inset:0;background:rgba(0,0,0,.4)"></div>`);
    expect(await page.evaluate(pinnedOverlap)).toEqual([]);
  });

  test("the problem names the two bars, never their pixels", async ({ page }) => {
    await page.setContent(bars(36));
    const a = await page.evaluate(pinnedOverlap);
    await page.evaluate(() => ((document.getElementById("rail") as HTMLElement).style.top = "20px"));
    expect(await page.evaluate(pinnedOverlap)).toEqual(a);
  });

  test("a pointer-events:none bar is ignored", async ({ page }) => {
    await page.setContent(bars(36).replace('id="rail"', 'id="rail" data-x style="pointer-events:none;top:36px"'));
    expect(await page.evaluate(pinnedOverlap)).toEqual([]);
  });
});

const menuUnder = (barStyle: string, bar = "") => `
  <div style="position:absolute;top:40px;left:20px;width:240px;z-index:1;background:#fff"><p>name</p><div role="menu" data-testid="m">
    ${'<button role="menuitem" style="display:block;height:40px;width:240px">row</button>'.repeat(4)}</div></div>
  <div data-testid="bar" ${bar} style="position:absolute;left:150px;width:300px;height:48px;background:#ccc;${barStyle}">bar</div>`;

test.describe("openMenuCovered", () => {
  test("a bar over a strip of an open menu is reported, once", async ({ page }) => {
    await page.setContent(menuUnder("top:128px;z-index:2"));
    expect(await page.evaluate(openMenuCovered)).toEqual([expect.stringContaining("m under bar")]);
  });

  test("the same bar behind the menu, beside it, or a cookie notice is not", async ({ page }) => {
    for (const html of [menuUnder("top:128px;z-index:0"), menuUnder("top:400px;z-index:2"), menuUnder("top:128px;z-index:2", 'role="status"')]) {
      await page.setContent(html);
      expect(await page.evaluate(openMenuCovered)).toEqual([]);
    }
  });
});

const PAGE_WITH_CITY_FIELD = `<input aria-label="חיפוש לפי עיר" style="width:200px;height:30px">`;
const dialog = (inner: string, attrs = "") =>
  `<div role="dialog" ${attrs} style="position:fixed;top:100px;left:0;width:300px;height:300px">${inner}</div>`;

test.describe("dialogDuplicates", () => {
  test("a city combobox in a dialog, with a city field outside, is reported", async ({ page }) => {
    await page.setContent(
      PAGE_WITH_CITY_FIELD + dialog(`<input role="combobox" aria-label="עיר" style="width:200px;height:30px">`),
    );
    const out = await page.evaluate(dialogDuplicates);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("city");
  });

  test("a native city select in a dialog is reported", async ({ page }) => {
    await page.setContent(
      PAGE_WITH_CITY_FIELD + dialog(`<select aria-label="בחירת עיר" style="width:200px;height:30px"><option>תל אביב</option></select>`),
    );
    expect(await page.evaluate(dialogDuplicates)).toHaveLength(1);
  });

  test("«צעירים» and «עירוני» are not the word «עיר»", async ({ page }) => {
    await page.setContent(
      `<button style="width:200px;height:30px">מוצרים לצעירים</button>` +
        dialog(`<input type="text" aria-label="גן עירוני" style="width:200px;height:30px">`),
    );
    expect(await page.evaluate(dialogDuplicates)).toEqual([]);
  });

  test("a long card link that mentions a city is not a city control", async ({ page }) => {
    await page.setContent(
      `<a href="#" style="display:block;width:300px;height:60px">מאפיית הכפר, לחם מחמצת ועוגות. משלוחים בכל העיר ובסביבה</a>` +
        dialog(`<input role="combobox" aria-label="עיר" style="width:200px;height:30px">`),
    );
    expect(await page.evaluate(dialogDuplicates)).toEqual([]);
  });

  test("a dialog without a city or search control is not reported", async ({ page }) => {
    await page.setContent(
      PAGE_WITH_CITY_FIELD + dialog(`<input type="text" aria-label="שם פרטי" style="width:200px;height:30px">`),
    );
    expect(await page.evaluate(dialogDuplicates)).toEqual([]);
  });

  test("the city dialog itself (location-modal-title) is exempt", async ({ page }) => {
    await page.setContent(
      PAGE_WITH_CITY_FIELD +
        dialog(`<h2 id="location-modal-title">עיר</h2><input role="combobox" aria-label="עיר" style="width:200px;height:30px">`, 'aria-labelledby="location-modal-title"'),
    );
    expect(await page.evaluate(dialogDuplicates)).toEqual([]);
  });

  test("the header search sheet is exempt", async ({ page }) => {
    await page.setContent(
      `<input type="search" aria-label="חיפוש באתר" style="width:200px;height:30px">` +
        dialog(`<input type="search" aria-label="חיפוש" style="width:200px;height:30px">`, 'data-testid="header-search-sheet"'),
    );
    expect(await page.evaluate(dialogDuplicates)).toEqual([]);
  });

  test("a closed (hidden) dialog is not reported", async ({ page }) => {
    await page.setContent(
      PAGE_WITH_CITY_FIELD +
        dialog(`<input role="combobox" aria-label="עיר" style="width:200px;height:30px">`).replace("position:fixed", "display:none;position:fixed"),
    );
    expect(await page.evaluate(dialogDuplicates)).toEqual([]);
  });
});

const HOOK_PAGE =
  PAGE_WITH_CITY_FIELD +
  `<div id="d" role="dialog" style="display:none;position:fixed;top:200px;left:0;width:300px;height:300px"><input role="combobox" aria-label="עיר" style="width:200px;height:30px"></div>` +
  `<div id="off" role="dialog" style="position:fixed;top:200px;left:0;width:300px;height:300px;transform:translateY(200vh)"><input role="combobox" aria-label="עיר" style="width:200px;height:30px"></div>` +
  `<div style="height:3000px"></div>` +
  `<div class="b" id="h" style="position:fixed;top:0;left:0;right:0;height:60px;background:#ccc">header</div>` +
  `<div id="rail" style="position:fixed;top:61px;left:0;right:0;height:60px;background:#eee">rail</div>`;

/** Loads HOOK_PAGE with the SHIPPED init script (stateChecksInitScript), collecting reports. */
async function loadHook(page: import("@playwright/test").Page): Promise<string[]> {
  const reported: string[] = [];
  await page.exposeBinding("__stateReport", (_s, p: string) => reported.push(p));
  await page.addInitScript({ content: stateChecksInitScript() });
  // Init scripts run on a real navigation, not on setContent, so serve the page from a route.
  await page.route("http://state-checks.test/", (r) =>
    r.fulfill({ contentType: "text/html; charset=utf-8", body: HOOK_PAGE }),
  );
  await page.goto("http://state-checks.test/");
  // Absence at load is read through the hook's own run, not after a fixed wait.
  await page.evaluate(() => (window as { __stateChecksRunNow?: () => Promise<unknown> }).__stateChecksRunNow?.());
  return reported;
}

test.describe("installStateChecks (the shipped hook, end to end)", () => {
  test("opening the dialog is what triggers the report, not loading", async ({ page }) => {
    const reported = await loadHook(page);
    expect(reported).toEqual([]);
    await page.evaluate(() => ((document.getElementById("d") as HTMLElement).style.display = "block"));
    await expect.poll(() => reported.length, { timeout: 3000 }).toBe(1);
    expect(reported[0]).toContain("dialog-duplicate");
  });

  test("a sheet mounted off-screen is checked when it slides in", async ({ page }) => {
    const reported = await loadHook(page);
    expect(reported).toEqual([]);
    await page.evaluate(() => ((document.getElementById("off") as HTMLElement).style.transform = "none"));
    await expect.poll(() => reported.length, { timeout: 3000 }).toBe(1);
  });

  test("a dialog reopened after closing is checked again", async ({ page }) => {
    const reported = await loadHook(page);
    const d = page.locator("#d");
    await d.evaluate((el: HTMLElement) => (el.style.display = "block"));
    await expect.poll(() => reported.length, { timeout: 3000 }).toBe(1);
    await d.evaluate((el: HTMLElement) => (el.style.display = "none"));
    // The hook's own run records the close (no fixed wait).
    await page.evaluate(() => (window as { __stateChecksRunNow?: () => Promise<unknown> }).__stateChecksRunNow?.());
    // A new label, so the reopen's problem is a new string (equal strings are reported once).
    await d.evaluate((el: HTMLElement) => {
      el.querySelector("input")!.setAttribute("aria-label", "בחירת עיר");
      el.style.display = "block";
    });
    await expect.poll(() => reported.length, { timeout: 3000 }).toBe(2);
  });

  test("a scroll at rest is what triggers the pinned check", async ({ page }) => {
    const reported = await loadHook(page);
    expect(reported).toEqual([]);
    // The rail slides under the header only once the page scrolls.
    await page.evaluate(() => {
      window.addEventListener("scroll", () => ((document.getElementById("rail") as HTMLElement).style.top = "36px"), { once: true });
      window.scrollTo(0, 400);
    });
    await expect.poll(() => reported.length, { timeout: 3000 }).toBe(1);
    expect(reported[0]).toContain("pinned-overlap");
  });
});

test.describe("windowAtBigText", () => {
  test("two buttons over each other give their sizes beside the problem, not as one", async ({ page }) => {
    const sizes: string[] = [];
    await page.setViewportSize({ width: 375, height: 812 });
    await page.exposeBinding("__stateDetail", (_s, line: string) => sizes.push(line));
    await page.addInitScript({ content: stateChecksInitScript() });
    await page.route("http://state-checks.test/", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<meta name="viewport" content="width=device-width"><main id="m">x</main>` }));
    await page.goto("http://state-checks.test/");
    await page.evaluate((html) => (document.getElementById("m")!.innerHTML = html), dialog(`<button>20</button><button style="margin-inline-start:-2em">27</button>`, 'data-testid="w"'));
    await expect.poll(() => sizes.length, { timeout: 3000 }).toBe(1);
    expect(sizes[0]).toMatch(/«w».* over .*fonts \w+.*20:[-\d,.]+px 27:/);
    expect(await page.evaluate(() => (window as unknown as { __stateProblems: string[] }).__stateProblems.filter((p) => p.includes("fonts")))).toEqual([]);
  });

  // Three buttons that cannot wrap: 270px in a phone's window, 540px with the text at 200%.
  const row = (wrap: string) => `<div style="display:flex;flex-wrap:${wrap}">${["one", "two", "three"].map((w) => `<button style="flex-shrink:0;width:5.6rem;font-size:1rem">${w}</button>`).join("")}</div>`;
  for (const [wrap, found] of [["nowrap", 1], ["wrap", 0]] as const) {
    test(`a row that is «${wrap}» in a window a flow opened gives ${found ? "a problem" : "none"}, and the text is as it was`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.addInitScript({ content: stateChecksInitScript() });
      await page.route("http://state-checks.test/", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<meta name="viewport" content="width=device-width"><main id="m">x</main>` }));
      await page.goto("http://state-checks.test/");
      await page.evaluate((html) => (document.getElementById("m")!.innerHTML = html), dialog(row(wrap), 'data-testid="w"'));
      const problems = () => page.evaluate(() => (window as unknown as { __stateProblems: string[] }).__stateProblems.filter((p) => p.startsWith("window-big-text")));
      await page.evaluate(() => (window as unknown as { __stateChecksRunNow: () => Promise<unknown> }).__stateChecksRunNow());
      expect((await problems()).length > 0).toBe(found > 0);
      expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("");
    });
  }

  // 2/1/2027: a phone lays the window out on the page's width, and an open bubble had made that 510px.
  test.describe("on a phone, with an explanation bubble open", () => {
    test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const bubble = `<span role="tooltip" style="position:absolute;top:0;inset-inline-start:10rem;width:14rem">about</span>`;
    const days = `<div style="display:flex">${["one", "two", "three"].map((w) => `<button style="width:25vw;font-size:12px">${w}</button>`).join("")}</div>`;
    for (const [where, inside, outside, found] of [["on the page behind a window that fits", days, bubble, 0], ["on the page behind a window that does not", row("nowrap"), bubble, 1], ["in the window itself", days + bubble, "", 0]] as const) {
      test(`${where}: ${found ? "a problem" : "none"}`, async ({ page }) => {
        await page.addInitScript({ content: stateChecksInitScript() });
        await page.route("http://state-checks.test/", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html dir="rtl"><meta name="viewport" content="width=device-width"><main id="m">x</main>` }));
        await page.goto("http://state-checks.test/");
        await page.evaluate((html) => (document.getElementById("m")!.innerHTML = html), outside + `<div role="dialog" data-testid="w" style="position:fixed;inset:0;top:100px">${inside}</div>`);
        await page.evaluate(() => (window as unknown as { __stateChecksRunNow: () => Promise<unknown> }).__stateChecksRunNow());
        const problems = await page.evaluate(() => (window as unknown as { __stateProblems: string[] }).__stateProblems.filter((p) => p.startsWith("window-big-text")));
        expect(problems.length > 0, problems.join("\n")).toBe(found > 0);
        if (outside) expect(await page.locator("[role=tooltip]").evaluate((el) => el.style.position)).toBe("absolute");
      });
    }
  });
});
