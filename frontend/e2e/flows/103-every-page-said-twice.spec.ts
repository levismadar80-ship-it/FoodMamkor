import { test, expect, type Page } from "./_cloudinary-stub";
import { pagesOf, type ScanEntry } from "../axe-routes";
import {
  GUEST_PAGES,
  NOT_TONIGHT,
  expectLoaded,
  keepRefreshedSession,
  notProvisioned,
  openReads,
  pageTurns,
  resolvePath,
  sessionOf,
} from "./_every-page";
import { OURS, blockCounts, repeats, textStill } from "./_repeated-copy";

/**
 * Spec:  103-every-page-said-twice (MEH-4467)
 *
 * No page of the site says one of our sentences twice. Every page of
 * ../axe-routes.ts as a visitor, a customer and a business owner, so a new page
 * is read unasked. In CI: the self-tests on every run, a seventh of the pages a
 * night. A sentence that belongs to every card of a list is written once above
 * the list (docs/COPY_STYLE.md §7).
 *
 * 30/12/2026: the group-buy page said «מי שהצטרפו בטלפון או בוואטסאפ נספרים
 * ליעד…» on both cards. Spec 68 asks for three times, so two cards passed.
 *
 * Not seen: a button or a link (a sticky copy is on purpose; screenChecks reads
 * two controls with one name), a sentence shorter than 20 letters or with a
 * value in it, the site footer, what a press opens, and the admin's pages.
 */

const TWICE = 2;
const ROLES = ["consumer", "producer"] as const;

/** key → the page that draws it twice on purpose, and why. Only shrinks: a key its page no longer repeats is stale and fails there. */
const KNOWN: Record<string, { on: string; why: string }> = {
  "process.matrix.catB.fruits.declare": { on: "/about/process", why: "a value of its table: vegetables and fruit have the same rule" },
};

const saidTwice = async (page: Page, known = KNOWN) => repeats(await blockCounts(page, { pageOnly: true }), TWICE, known);

async function expectSaidOnce(page: Page, entry: ScanEntry): Promise<void> {
  const target = await resolvePath(page, entry);
  const reads = openReads(page);
  const res = await page.goto(target);
  expect(res?.status(), `${target} answers 200`).toBe(200);
  await expect(page.locator("h1, h2").filter({ visible: true }).first()).toBeVisible();
  await expectLoaded(page, reads, target);
  await textStill(page);
  expect(await saidTwice(page), `our sentence twice on ${target}`).toEqual([]);
  const all = (await saidTwice(page, {})).join("\n");
  const stale = Object.keys(KNOWN).filter((key) => KNOWN[key].on === entry.route && !all.includes(` ${key} `));
  expect(stale, `stale KNOWN keys, ${target} no longer says them twice`).toEqual([]);
}

test.describe("control: the reader sees a sentence said twice", () => {
  const [sentence] = OURS.keys();
  const html = (...parts: string[]) => `<html dir="rtl"><body><main>${parts.join("")}</main></body></html>`;

  for (const [what, parts, found] of [
    ["on two cards", [`<div><p>${sentence}</p></div>`, `<div><p>${sentence}</p></div>`], 1],
    ["once", [`<p>${sentence}</p>`], 0],
    ["once, and once where nobody sees it", [`<p>${sentence}</p>`, `<p style="display:none">${sentence}</p>`], 0],
    ["once, and once in the site footer", [`<p>${sentence}</p>`, `</main><footer><p>${sentence}</p></footer><main>`], 0],
    ["on two buttons", [`<button>${sentence}</button>`, `<button>${sentence}</button>`], 0],
  ] as const) {
    test(what, async ({ page }) => {
      await page.setContent(html(...parts));
      expect(await saidTwice(page)).toHaveLength(found);
    });
  }
});

const turn = pageTurns();

test.describe("said once on every public page", () => {
  for (const entry of GUEST_PAGES) {
    const tonight = turn();

    test(entry.route, entry.details ?? {}, async ({ page }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- the nightly turn, not the product
      test.skip(!tonight(), NOT_TONIGHT);
      await expectSaidOnce(page, entry);
    });
  }
});

for (const role of ROLES) {
  test.describe(`said once on every page, signed in as ${role}`, () => {
    const reason = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gates on the login fixture and its password, not on the product (specs 12 and 25)
    test.skip(reason !== null, reason ?? "");
    test.use({ storageState: async ({}, use) => use(sessionOf(role)) });

    for (const entry of pagesOf(role)) {
      const tonight = turn();

      test(entry.route, entry.details ?? {}, async ({ page }) => {
        // eslint-disable-next-line playwright/no-skipped-test -- the nightly turn, not the product
        test.skip(!tonight(), NOT_TONIGHT);
        await expectSaidOnce(page, entry);
        expect(new URL(page.url()).pathname, "still signed in").not.toMatch(/\/login$/);
        await keepRefreshedSession(page, role);
      });
    }
  });
}
