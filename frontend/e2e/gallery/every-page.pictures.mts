import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { SCREENS, steady } from "../../../scripts/ci/screen-states.mjs";
import { PREVIEW_PAGE, pagesOf, type ScanEntry } from "../axe-routes";
import { postLogin } from "../flows/_list-read";
import { SUMMARY_ROWS, changeReads } from "../summary-rows";
import { serveImagesFromCache } from "../visual/image-cache";

// `import` from an .mts file skips the «@/» paths of what it loads (lib/orders-guide.js), `require` does not.
const { GUEST_PAGES, SIGNED_IN_ROLES, expectLoaded, keepRefreshedSession, notProvisioned, openReads, resolvePath, sessionOf } =
  createRequire(import.meta.url)("../flows/_every-page") as typeof import("../flows/_every-page");

/**
 * Module:   every-page.pictures (MEH-4467, Sapir 26/12/2026)
 * Purpose:  One picture of every page of the site, as the role that opens it,
 *           on a phone and on a computer, and of the owner's home in each state
 *           of her business. reg-cli puts them side by side with the last ones.
 * Input:    axe-routes.ts, the list a new page must join (AxeRouteCoverage.test.js),
 *           so the gallery has no list of its own; SCREENS of screen-states.mjs.
 * Output:   gallery/actual/<who>/<width>/<page title> (<route>).png. The route,
 *           never the address: an address holds a personal link.
 * Does NOT: judge a picture, or run against staging or production: the gallery is
 *           public, and only the example database has nobody's details in it.
 */

const WHO = { guest: "1 אורחים", consumer: "2 לקוחה", producer: "3 בית עסק", states: "4 מצבי בית העסק", admin: "5 ניהול" };

test.beforeAll(({}, info) => {
  const { hostname } = new URL(info.project.use.baseURL ?? "");
  if (!["localhost", "127.0.0.1"].includes(hostname)) throw new Error(`pictures are taken of a local site only, not of ${hostname}`);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  // The real photos, each fetched once a worker: a gallery of blank ones is no gallery (e2e/CLAUDE.md, Cloudinary bandwidth).
  await serveImagesFromCache(page);
});

/** A bar fixed to the bottom of the screen would cover the middle of a whole-page picture: it goes to the page's end. */
const barsToTheEnd = () => {
  document.documentElement.style.position = "relative";
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (getComputedStyle(el).position === "fixed" && !el.closest("[role=dialog]") && el.getBoundingClientRect().top > innerHeight / 2) el.style.setProperty("position", "absolute", "important");
  }
};

async function keep(page: Page, who: string, name: string): Promise<void> {
  const file = path.join(test.info().config.metadata.pictures, who, test.info().project.name, `${name.replace(/[\\/:*?"<>|#%\n\r]+/g, " ").trim()}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.evaluate(barsToTheEnd);
  fs.writeFileSync(file, await steady(page));
}

/** Ends with the route, so two pages with one title stay two pictures. */
const named = (title: string, route: string) => `${title.replace(/\s+/g, " ").trim().slice(0, 50)} (${route.replaceAll("/", "·")})`;

async function expectPicture(page: Page, entry: ScanEntry, who: string): Promise<void> {
  const address = await resolvePath(page, entry);
  await changeReads(page, SUMMARY_ROWS);
  const reads = openReads(page);
  const res = await page.goto(address);
  expect(res?.status()).toBe(200);
  const title = page.getByRole("heading", { level: 1 }).filter({ visible: true }).first();
  await expect(title).toBeVisible();
  await expectLoaded(page, reads, entry.route);
  await keep(page, who, named(await title.innerText(), entry.route));
}

test.describe("guest", () => {
  for (const entry of GUEST_PAGES) test(entry.route, ({ page }) => expectPicture(page, entry, WHO.guest));
});

for (const role of SIGNED_IN_ROLES) {
  test.describe(role, () => {
    test.use({ storageState: async ({}, use) => use(sessionOf(role)) });
    for (const entry of pagesOf(role)) {
      test(entry.route, async ({ page }) => {
        expect(notProvisioned(role)).toBeNull();
        await expectPicture(page, entry, WHO[role]);
        await keepRefreshedSession(page, role);
      });
    }
  });
}

test(PREVIEW_PAGE.route, async ({ page }) => {
  const login = await postLogin(page.request, { email: PREVIEW_PAGE.as, password: process.env.DEMO_OWNER_PASSWORD });
  expect(login.ok()).toBe(true);
  const { access_token: token } = (await login.json()) as { access_token: string };
  await page.addInitScript((t) => localStorage.setItem("token", t), token);
  await expectPicture(page, PREVIEW_PAGE, WHO.producer);
});

const home = SCREENS["owner-home"];
const STATE_NAMES: Record<string, string> = {
  "draft-missing": "טיוטה, חסרים פרטים",
  "draft-verify": "טיוטה, הטלפון לא אומת",
  "draft-ready": "טיוטה מוכנה לשליחה",
  pending: "מחכה לאישור",
  changes: "התבקשו תיקונים",
  rejected: "נדחה, אפשר לשלוח שוב",
  "rejected-capped": "נדחה, בלי שליחה נוספת",
  inactive: "לא פעיל",
  approved: "מאושר",
  "new-number": "מאושר, מספר חדש לא אומת",
  vacation: "בחופשה עד תאריך",
  closed: "סגור בלי תאריך",
};

test.describe("owner's home, by state", () => {
  test.use({ storageState: async ({}, use) => use(sessionOf("producer")) });
  for (const [name, state] of Object.entries(home.states)) {
    test(name, async ({ page }) => {
      const changed = new Set<string>();
      await page.route("**/api/**", async (route) => {
        const api = new URL(route.request().url()).pathname.slice("/api".length);
        if (route.request().method() !== "GET" || !home.needs.includes(api)) return route.fallback();
        const answer = await route.fetch();
        await route.fulfill({ response: answer, json: home.patch(api, await answer.json(), state) });
        changed.add(api);
      });
      await page.goto(home.route);
      await page.locator(home.ready).first().waitFor();
      expect(changed.size, "the page read the business in this state").toBeGreaterThan(0);
      await keep(page, WHO.states, STATE_NAMES[name] ?? name);
      await keepRefreshedSession(page, "producer");
    });
  }
});
