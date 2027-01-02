/**
 * Spec:     103-every-window (MEH-4467)
 * Purpose:  Proves that the nightly check of the windows sees what it is there
 *           for: one good window passes, and one with each fault does not.
 * Why:      a check that finds nothing in 138 windows looks the same as a check
 *           that measures nothing.
 * Closest:  91-keyboard-in-windows walks the keyboard inside a few windows of the
 *           site; 97-every-form proves itself the same way, for forms.
 * Does NOT: open the windows of the site: gallery/every-window.pictures.ts does,
 *           at night, with a picture of each.
 */
import { test, expect } from "./_cloudinary-stub";
import { WindowOnPage } from "./_window-check";
import type { WindowEntry } from "../window-list";

test.use({ loadGuard: "off" });

test.beforeEach(({}, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: the sizes are set by the pages below
  test.skip(info.project.name !== "mobile", "the phone project only");
});

type Parts = { inside?: string; style?: string; close?: string; after?: string };

/** A page with one button and the window it opens. */
const pageWith = ({ inside = "", style = "", close = "box.hidden=true", after = "opens.focus()" }: Parts) => `<!doctype html>
<html lang="he" dir="rtl"><head><title>בדיקה</title><meta name="viewport" content="width=device-width">
<style>.bg-surface{background-color:#fff} .rounded-t-xl{border-radius:20px 20px 0 0} [hidden]{display:none!important} button{min-height:48px;min-width:48px;font-size:1rem} #box{position:fixed;inset:auto 0 0;max-height:80vh;overflow:auto;background:#fff;color:#111;padding:16px;border-radius:20px 20px 0 0;${style}}</style></head>
<body><main><h1>דף</h1><button id="opens" onclick="box.hidden=false;shut.focus()">פתיחה</button></main>
<div id="box" role="dialog" aria-modal="true" aria-label="שאלה" data-testid="box" hidden><i data-sheet-handle></i><p>למחוק את המוצר?</p>${inside}
<button id="shut" onclick="${close};${after}">ביטול</button></div></body></html>`;

const ENTRY: WindowEntry = { file: "control", role: "guest", at: "/", open: ["פתיחה"], is: "#box" };

/** The top of a window as ui/WindowHead draws it. */
const head = (x = "", title = "") => `<div data-window-head style="display:flex;align-items:center;position:relative"><h2 style="flex:1;margin:0;font-size:20px;${title}">להוסיף אירוע</h2><button aria-label="סגירה" onclick="box.hidden=true;opens.focus()" style="background:none;border:0;${x}"><svg width="20" height="20" aria-hidden="true"></svg></button></div><p style="margin:8px 0">רושמים את בית העסק.</p>`;

const FAULTS: Record<string, [Parts, RegExp]> = {
  "a small button": [{ inside: '<button style="min-height:0;min-width:0;height:20px;width:20px;padding:0">x</button>' }, /Tap target/],
  "a button cut by the screen": [{ inside: '<button style="position:fixed;left:-30px;top:300px;width:90px">שמירה</button>' }, /cut by the screen: "שמירה"|offscreen/],
  "a button under something else": [{ inside: '<div style="position:relative"><button>שמירה</button><span style="position:absolute;inset:0;background:#fff"></span></div>' }, /covered: "שמירה"/],
  "text that does not fit when it is big": [{ inside: '<p style="white-space:nowrap;overflow:hidden">כל הפרטים של ההזמנה יימחקו ולא יהיה אפשר להחזיר</p>' }, /at 200%/],
  "a field with no name": [{ inside: '<input style="height:48px;width:200px">' }, /axe label/],
  "an X above the title": [{ inside: head("position:absolute;top:0;left:0", "margin-top:40px") }, /X is not on the title's line/],
  "a title away from its words": [{ inside: head("", "margin-inline-start:24px") }, /title does not start where/],
  "a link at the side of a full-width button": [{ inside: `${head()}<button style="width:100%;background:#2e6853;color:#fff;border:0">רשמו בית עסק</button><div><a href="/login" style="display:inline-block;padding:14px 0">כבר רשומים?</a></div>` }, /link under a full-width button/],
  "two fields of two sizes": [{ inside: `${head()}<label>מייל <input type="email" style="height:48px"></label><label>טלפון <input type="tel" style="height:60px"></label>` }, /fields of one window are not one size/],
  "a link with a line of its own": [{ inside: `${head()}<p><a href="/login" style="display:inline-block;padding:14px 0;text-underline-offset:9px">התחברות</a></p>` }, /line under a link is not at the site's distance/],
  "a window with a ground of its own": [{ style: "background:#eee" }, /not drawn like the site's other windows: the ground/],
  "a window with a corner of its own": [{ style: "border-radius:8px" }, /not drawn like the site's other windows: the corner/],
  "a window that does not close": [{ close: "void 0", after: "void 0" }, /close/],
  "the focus lost after it closed": [{ after: "document.activeElement.blur()" }, /focus is nowhere/],
};

test.describe("the check itself", () => {
  // These pages are written here with a fault in each, and each test expects its
  // fault. The end-of-test check would fail them for it; it stays on for the site's windows.
  test.use({ stateChecksMode: "off" });

  test("a window from the bottom with no handle is a fault", async ({ page }) => {
    await page.setContent(pageWith({}).replace("<i data-sheet-handle></i>", ""));
    expect(await wrongIn(new WindowOnPage(page, ENTRY))).toEqual([expect.stringMatching(/no handle to pull it down by/)]);
  });

  const wrongIn = async (shown: WindowOnPage) => {
    await shown.open();
    return [...(await shown.faults()), ...(await shown.close("button"))];
  };

  test("a good window is clean", async ({ page }) => {
    await page.setContent(pageWith({}));
    expect(await wrongIn(new WindowOnPage(page, ENTRY))).toEqual([]);
  });

  test("a good top, with a link in the middle under its button, is clean", async ({ page }) => {
    await page.setContent(pageWith({ inside: `${head()}<button style="width:100%;background:#2e6853;color:#fff;border:0">רשמו בית עסק</button><a href="/login" style="display:block;text-align:center;padding:14px 0">כבר רשומים?</a>` }));
    expect(await wrongIn(new WindowOnPage(page, ENTRY))).toEqual([]);
  });

  test("two fields of one size and an ordinary link are clean", async ({ page }) => {
    await page.setContent(pageWith({ inside: `${head()}<label>מייל <input type="email" style="height:48px"></label><label>טלפון <input type="tel" style="height:48px"></label><p><a href="/login" style="display:inline-block;padding:14px 0">התחברות</a></p>` }));
    expect(await wrongIn(new WindowOnPage(page, ENTRY))).toEqual([]);
  });

  for (const [fault, [parts, seen]] of Object.entries(FAULTS)) {
    test(`a window with this fault: ${fault}`, async ({ page }) => {
      await page.setContent(pageWith(parts));
      expect((await wrongIn(new WindowOnPage(page, ENTRY))).join("\n")).toMatch(seen);
    });
  }

  test("a window with no button that closes it", async ({ page }) => {
    await page.setContent(pageWith({}).replace(">ביטול<", ">אישור<"));
    expect((await wrongIn(new WindowOnPage(page, ENTRY))).join("\n")).toMatch(/no button closes it/);
  });

  test("another window than the one listed is a fault, not a pass", async ({ page }) => {
    await page.setContent(pageWith({}));
    await expect(new WindowOnPage(page, { ...ENTRY, is: "#another" }).open()).rejects.toThrow(/the window is #another/);
  });

  test("a window that never opens is a fault, not a skip", async ({ page }) => {
    await page.setContent(pageWith({}).replace("box.hidden=false;", ""));
    await expect(new WindowOnPage(page, ENTRY).open()).rejects.toThrow(/a window opened/);
  });
});
