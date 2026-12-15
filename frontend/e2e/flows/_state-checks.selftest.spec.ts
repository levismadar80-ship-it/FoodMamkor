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
import { pinnedOverlap, dialogDuplicates, installStateChecks } from "./_state-checks";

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

  test("a pointer-events:none bar is ignored", async ({ page }) => {
    await page.setContent(bars(36).replace('id="rail"', 'id="rail" data-x style="pointer-events:none;top:36px"'));
    expect(await page.evaluate(pinnedOverlap)).toEqual([]);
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

test.describe("installStateChecks (the hook, end to end)", () => {
  test("opening the dialog is what triggers the report, not loading", async ({ page }) => {
    const reported: string[] = [];
    await page.exposeBinding("__stateReport", (_s, p: string) => reported.push(p));
    await page.addInitScript({
      content: `(${installStateChecks.toString()})(${pinnedOverlap.toString()}, ${dialogDuplicates.toString()});`,
    });
    // Init scripts run on a real navigation, not on setContent, so serve the page from a route.
    await page.route("http://state-checks.test/", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body:
          PAGE_WITH_CITY_FIELD +
          `<div id="d" role="dialog" style="display:none;position:fixed;top:100px;left:0;width:300px;height:300px"><input role="combobox" aria-label="עיר" style="width:200px;height:30px"></div>`,
      }),
    );
    await page.goto("http://state-checks.test/");
    await page.waitForTimeout(600);
    expect(reported).toEqual([]);
    await page.evaluate(() => ((document.getElementById("d") as HTMLElement).style.display = "block"));
    await expect.poll(() => reported.length, { timeout: 3000 }).toBe(1);
    expect(reported[0]).toContain("dialog-duplicate");
  });
});
