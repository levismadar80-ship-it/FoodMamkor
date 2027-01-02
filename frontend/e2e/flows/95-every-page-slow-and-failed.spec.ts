import type { Page, Route } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { pagesOf, type ScanEntry } from "../axe-routes";
import {
  GUEST_PAGES,
  SIGNED_IN_ROLES,
  keepRefreshedSession,
  notProvisioned,
  resolvePath,
  sessionOf,
} from "./_every-page";

/**
 * Spec:  95-every-page-slow-and-failed (MEH-4467)
 *
 * Every page of ../axe-routes.ts, as the role that uses it, when the API is
 * bad. Failed: every read answers 500, and a page that reads something of its
 * own says it did not load («עדיין אין מתכונים» over a failed read tells an
 * owner her recipes are gone). Slow: every read is held; the page shows a
 * loader or its content, never a blank screen or a «there is nothing» line
 * before the answer came.
 *
 * 24/12/2026, before the fixes: the owner's recipes and group buys said she
 * had none; the admin's new-business form had no categories and no word why,
 * and was blank while they loaded; the admin's reports and categories said
 * «אין» until the answer came.
 *
 * Stub, not mock: no answer of the backend is asserted, only what the page
 * draws when there is none.
 *
 * Limits: the browser's reads only. What the server draws is not failed here
 * (it is on screen already), and a page whose first read fails says one
 * message for all of them. Session reads pass, so the page stays signed in.
 * A dialog, a closed row or a second tab is not opened.
 */

/** The session: failing it signs the visitor out, a different subject. */
const SESSION = /^\/api\/(auth\/|producers\/me$)/;
/**
 * Reads of the header, the menu and the layouts, on every page, and the pages
 * where the same read is the page's own subject, so it counts there.
 */
const CHROME: Record<string, string[]> = {
  "/api/experiences/count": [],
  "/api/events/upcoming": [],
  "/api/group-buys": ["/group-buys"],
  "/api/users/me/favorites": ["/favorites"],
  "/api/users/me/orders/any": [],
  "/api/producers/me/order-settings": ["/producer/dashboard/orders"],
  "/api/admin/dashboard": ["/admin"],
  "/api/rescue/offers": ["/rescue"], // the menu shows the rescue row when there is an offer
};
const isChrome = (read: string, route: string) => read in CHROME && !CHROME[read].includes(route);

const FROM_SERVER = "the server drew this part with the page; the read only refreshes it";
const EXTRA = "a side block that is left out; the page's own subject is on screen";
/** The home page, and the copy of it at a set width. The grid has the «סינון» panel too; same decision as /producers below. */
const HOME: Array<[read: RegExp, why: string]> = [
  [/^\/api\/(holiday-mode|stats|producers)$/, FROM_SERVER],
  [/^\/api\/producers\?facets$/, "the \"סינון\" numbers only; every choice stays and the panel asks again when opened (MEH-4239)"],
];

/**
 * Page → the reads it may lose without a word, and why. A read that is not
 * here and shows no message fails, so a new read on a listed page is seen.
 */
const SILENT: Record<string, Array<[read: RegExp, why: string]>> = {
  "/dev/viewport-home": HOME,
  "/": HOME,
  "/producers": [
    [/^\/api\/categories$/, FROM_SERVER],
    // Sapir, 27/12/2026, by delegating the decision («תחקור מה כדאי לעשות מאשרת מה שתחליט»): the «סינון»
    // numbers are left out when their read fails; every choice stays (lib/use-facet-counts.js). The list read itself still has to say it.
    [/^\/api\/producers\?facets$/, "the \"סינון\" numbers only; every choice stays and the panel asks again when opened (MEH-4239)"],
  ],
  "/producer/[id]": [
    // This address is not drawn by the server (the /[slug] page is). With one review or more the section says it failed, with a retry
    // (ReviewsSection.test.jsx «a failed read shows an error with a retry»), so this line is for a business whose own record counts none.
    [/^\/api\/producers\/[^/]+\/reviews$/, "the business record read before it says there are no reviews; with one or more, the failure is told with a retry"],
    [/^\/api\/(rescue\/offers|events|experiences|producers\/[^/]+\/recipes)$/, EXTRA],
    [/^\/api\/producers\/[^/]+\/google-rating$/, "Google's number is left out with no line in its place, on purpose (GoogleRatingLine.jsx)"],
  ],
  "/[slug]": [
    [/^\/api\/producers\/[^/]+\/(google-rating|reviews)$/, FROM_SERVER],
    [/^\/api\/(rescue\/offers|events|experiences|producers\/[^/]+\/recipes)$/, EXTRA],
  ],
  "/events": [[/^\/api\/events$/, FROM_SERVER]],
  "/experiences": [[/^\/api\/experiences$/, FROM_SERVER]],
  "/group-buys": [[/^\/api\/group-buys(\/counts)?$/, FROM_SERVER]],
  "/cart": [[/^\/api\/producers$/, EXTRA]],
  "/events/[id]": [[/^\/api\/events(\/[^/]+)?$/, FROM_SERVER]],
  "/experiences/[id]": [
    [/^\/api\/experiences\/[^/]+$/, FROM_SERVER],
    [/^\/api\/experiences$/, EXTRA], // «more from this business» (lib/use-more-from-business.js)
  ],
  "/group-buys/[id]": [[/^\/api\/(group-buys|producers)\/[^/]+$/, FROM_SERVER]],
  "/register/producer": [[/^\/api\/categories$/, "read for step 3, which says it with a retry (register-categories-failed)"]],
  "/settings": [[/^\/api\/users\/me\/email-status$/, "a hint shown only when our mail bounces; a failed read shows nothing, never a blocker (EmailBouncedBanner.jsx)"]],
  "/register/organizer": [[/^\/api\/categories$/, "an organizer picks no category"]],
  "/order/[id]": [[/^\/api\/producers\/[^/]+$/, "the business's own link and contact button are left out; the order is on screen (OrderBusinessLinks)"]],
  "/producer/dashboard/edit": [[/^\/api\//, "each card reads for itself and says so when it is opened"]],
  "/producer/dashboard/events/new": [[/^\/api\/producers\/me\/locations$/, "the saved places are a convenience; the city and address fields stay (EventPlaceField)"]],
};

/** What the site says when something did not load. */
const SAYS_FAILED = /לא הצלחנו|לא הצליח|שגיאה ב|נכשל|השתבש|משהו נתקע|לא זמין/;
/**
 * A short line that says there is nothing. Not a question («אין עדיין
 * חשבון?»), not a sentence of a guide, and not «אין הטבה פעילה», a choice in
 * a form whose answer comes with the session read, nor «אין כאן עגלות» (the
 * cart is kept in the browser), nor «אין גלוטן במקום הייצור» (a tick box),
 * nor «אין שעות קבועות» and «אין יותר מקומות» (facts the server drew), nor
 * «אין מסמך שאפשר לבדוק», which on /about/process explains when a badge is not given.
 */
const SAYS_NONE = /^(?=.{1,40}$)(?!.*\?)(?!אין הטבה פעילה|אין כאן עגלות|אין גלוטן|אין שעות קבועות|אין יותר מקומות|אין מסמך שאפשר לבדוק)(.*עדיין )?(אין |.*לא מצאנו|.*לא נמצא)/;

type Reads = { held: Route[]; seen: string[]; release: () => Promise<void> };

/** Every GET of the page but the session's: answered 500, or held until `release`. */
async function breakReads(page: Page, how: "failed" | "slow"): Promise<Reads> {
  let holding = how === "slow";
  const reads: Reads = {
    held: [],
    seen: [],
    release: async () => {
      holding = false;
      await Promise.all(reads.held.map((route) => route.fallback()));
    },
  };
  await page.route("**/api/**", async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (route.request().method() !== "GET" || SESSION.test(pathname)) return route.fallback();
    // The «סינון» numbers are their own read of the list address; mark it so it can be told apart.
    reads.seen.push(searchParams.get("facets") === "true" ? `${pathname}?facets` : pathname);
    if (how === "failed") {
      return route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" }); // backend/app/middleware.py
    }
    if (!holding) return route.fallback();
    reads.held.push(route);
  });
  return reads;
}

/** The visible lines of the page's own part, and whether a loader is drawn in it. */
const readMain = (page: Page) =>
  page.evaluate(() => {
    const main = [...document.querySelectorAll("main")].find((m) => m.checkVisibility());
    const loaders = main?.querySelectorAll('[aria-busy="true"], [data-route-loader], .skeleton-box') ?? [];
    return {
      lines: (main?.innerText ?? "").split("\n").map((l) => l.trim()).filter(Boolean),
      loading: [...loaders].some((el) => el.checkVisibility()),
    };
  });

/**
 * The page sent its first reads and then nothing new for `frames` frames. The
 * header reads on every page, so a page that never hydrated fails here.
 */
async function readsSettled(page: Page, reads: Reads, frames = 45): Promise<void> {
  await expect.poll(() => reads.seen.length, { message: "control: the page read the API" }).toBeGreaterThan(0);
  await expect(async () => {
    const before = reads.seen.length;
    await page.evaluate(
      (n) => new Promise<void>((done) => {
        const tick = (left: number) => (left === 0 ? done() : requestAnimationFrame(() => tick(left - 1)));
        tick(n);
      }),
      frames,
    );
    expect(reads.seen, "no new read").toHaveLength(before);
  }).toPass();
}

async function openWithBrokenReads(page: Page, entry: ScanEntry, how: "failed" | "slow"): Promise<Reads> {
  const target = await resolvePath(page, entry);
  const reads = await breakReads(page, how);
  const res = await page.goto(target);
  expect(res?.status(), `${target} answers 200`).toBe(200);
  await readsSettled(page, reads);
  return reads;
}

async function expectSaysItFailed(page: Page, entry: ScanEntry): Promise<void> {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  const reads = await openWithBrokenReads(page, entry, "failed");
  await expect(page.locator('main [aria-busy="true"]:visible'), "the loader ends").toHaveCount(0);
  const silent = SILENT[entry.route.split("?")[0]] ?? []; // a second state of a page reads what the page reads (MEH-4590)
  // Polled: a read that starts after the session's own answer can fail while the
  // page draws, and one look came before its message (nightly run 52655393831).
  let lines: string[] = [];
  await expect.poll(async () => {
    ({ lines } = await readMain(page));
    const own = [...new Set(reads.seen)].filter((r) => !isChrome(r, entry.route) && !silent.some(([read]) => read.test(r)));
    if (own.length === 0 || lines.some((l) => SAYS_FAILED.test(l))) return "";
    return `${own.join(", ")}\non screen: ${lines.slice(-6).join(" / ")}`;
  }, { message: "reads that failed with no message" }).toBe("");
  expect(lines.length, "the page is not blank").toBeGreaterThan(0);
  expect(lines.filter((l) => SAYS_NONE.test(l)), "says there is nothing over a read that failed").toEqual([]);
  expect(crashes, "a page error").toEqual([]);
}

async function expectWaits(page: Page, entry: ScanEntry): Promise<void> {
  const reads = await openWithBrokenReads(page, entry, "slow");
  const during = await readMain(page);
  expect(during.lines.length > 1 || during.loading, `blank while it loads; on screen: ${during.lines.join(" / ")}`).toBe(true);
  expect(during.lines.filter((l) => SAYS_NONE.test(l)), "says there is nothing before the answer came").toEqual([]);
  await reads.release();
  await expect(page.locator('main [aria-busy="true"]:visible'), "the loader ends").toHaveCount(0);
  const { lines } = await readMain(page);
  expect(lines.length, "the page is not blank").toBeGreaterThan(0);
}

// The guard is off because the site logs a read that failed, which is the
// subject; expectSaysItFailed collects page errors itself.
test.use({ loadGuard: "off", viewport: { width: 375, height: 812 } });

// The same reads and the same words on a computer; one width is enough.
test.beforeEach(({ page: _page }, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gates on the Playwright project, which the product cannot move
  test.skip(!info.project.use.isMobile, "one width: the subject is the answer, not the layout");
});

test.describe("the check itself", () => {
  test("the words of a failure and of an empty list are told apart", () => {
    for (const said of ["לא הצלחנו לטעון את הרשימה.", "שגיאה בטעינת נתונים", "טעינת הבקשות נכשלה", "משהו השתבש, נסו שוב"]) {
      expect(said).toMatch(SAYS_FAILED);
      expect(said).not.toMatch(SAYS_NONE);
    }
    for (const none of ["עדיין אין מתכונים", "אין דיווחים פתוחים", "לא מצאנו בתי עסק", "המתכון לא נמצא"]) {
      expect(none).toMatch(SAYS_NONE);
      expect(none).not.toMatch(SAYS_FAILED);
    }
    for (const text of ["אין עדיין חשבון? הצטרפו ←", "אין באמור בסעיף זה כדי להטיל על מפעילת האתר חובת פיקוח"]) {
      expect(text).not.toMatch(SAYS_NONE);
    }
  });
});

const CHECKS = [
  { name: "a failed API says so", expectOn: expectSaysItFailed },
  { name: "a slow API is waited for", expectOn: expectWaits },
];

for (const { name, expectOn } of CHECKS) {
  test.describe(`${name}, public pages`, () => {
    for (const entry of GUEST_PAGES) {
      test(entry.route, entry.details ?? {}, async ({ page }) => {
        await expectOn(page, entry);
      });
    }
  });

  for (const role of SIGNED_IN_ROLES) {
    test.describe(`${name}, signed in as ${role}`, () => {
      const reason = notProvisioned(role);
      // eslint-disable-next-line playwright/no-skipped-test -- gates on the login fixture and its password, not on the product (specs 12 and 25)
      test.skip(reason !== null, reason ?? "");
      test.use({ storageState: async ({}, use) => use(sessionOf(role)) });

      for (const entry of pagesOf(role)) {
        test(entry.route, entry.details ?? {}, async ({ page }) => {
          await expectOn(page, entry);
          expect(new URL(page.url()).pathname, "still signed in").not.toMatch(/\/login$/);
          await keepRefreshedSession(page, role);
        });
      }
    });
  }
}
