/**
 * Module:   90-hebrew-on-the-english-site
 * Purpose:  On /en, the texts a business wrote in Hebrew are marked lang="he",
 *           so a screen reader reads them with a Hebrew voice (WCAG 3.1.2,
 *           MEH-4467).
 *           And every page of /en draws its text by its own language: the full
 *           stop of a Hebrew sentence, a Hebrew hint, a number range
 *           (_text-direction.ts; spec 12 reads the Hebrew pages). In CI: the
 *           self-tests on every run, a seventh of the pages a night.
 *           The same pages: no short button label in two lines (_label-faults.ts).
 * Why here: axe checks that a `lang` value is valid, not that a foreign text
 *           has one. Only the rendered page shows which texts are left bare.
 * Does NOT: ask for a mark on names of people, businesses and places inside our
 *           own English sentences (the rule exempts proper names).
 * History:  MEH-4467 (creation).
 */
import { test, expect, type Page } from "./_cloudinary-stub";
import { pagesOf, type ScanEntry } from "../axe-routes";
import { GUEST_PAGES, NOT_TONIGHT, expectLoaded, keepRefreshedSession, notProvisioned, openReads, pageTurns, resolvePath, sessionOf } from "./_every-page";
import { againstItsLanguage } from "./_text-direction";
import { readLabels } from "./_label-faults";
import { brokenWords } from "./_filled-page";

for (const [route, marker] of [
  ["/en/producers", '[data-testid="producer-card"]'],
  ["/en/events", "main h3"],
] as const) {
  test(`${route}: descriptions in Hebrew carry lang="he"`, async ({ page }) => {
    await page.goto(route);
    await expect(page.locator(marker).filter({ visible: true }).first()).toBeVisible();
    const texts = await page.locator("main p").evaluateAll((nodes) =>
      nodes
        // A sentence: four Hebrew words or more, and not a «name · city» line.
        .filter((node) => !node.textContent?.includes("·") && (node.textContent?.match(/[\u05d0-\u05ea]{2,}/g) ?? []).length >= 4)
        .map((node) => ({ text: node.textContent?.slice(0, 40), lang: node.closest("[lang]")?.getAttribute("lang") })),
    );
    expect(texts.length, "Hebrew sentences on the page").toBeGreaterThan(0);
    expect(texts.filter(({ lang }) => lang !== "he")).toEqual([]);
  });
}

test.describe("control: the reader sees text laid out against its language", () => {
  const html = (dir: string, body: string) => `<html dir="${dir}"><meta charset="utf-8"><body>${body}</body></html>`;
  const plain = "<style>::placeholder{unicode-bidi:plaintext}</style>";

  for (const [what, dir, body, found] of [
    ["a Hebrew hint in a left-to-right field", "rtl", '<input dir="ltr" placeholder="כתובת המייל">', 1],
    ["the same hint, laid out by its language", "rtl", `${plain}<input dir="ltr" placeholder="כתובת המייל">`, 0],
    ["an address as the hint", "rtl", `${plain}<input dir="ltr" placeholder="name@example.com">`, 0],
    ["a Hebrew sentence on an English page", "ltr", "<p>לחמי מחמצת.</p>", 1],
    ["the same sentence in a bdi", "ltr", "<p><bdi>לחמי מחמצת.</bdi></p>", 0],
    ["a Hebrew name that opens with a bracket on an English page", "ltr", "<p>(איסוף) משק</p>", 1],
    ["a full stop after a bracket on an English page", "ltr", "<p>לחם (בלבד).</p>", 1],
    ["a bracket at the end, which the browser places right by itself", "ltr", "<p>משק (איסוף)</p>", 0],
    ["an English sentence that ends with a Hebrew name", "ltr", "<p>Mehamakor / מהמקור.</p>", 0],
    ["a Hebrew sentence that ends in English", "rtl", "<p>כתבו לנו ב-WhatsApp.</p>", 0],
    ["hours with a long dash in Hebrew", "rtl", "<p>פתוח 09:00–13:00</p>", 1],
    ["the same hours, isolated", "rtl", "<p>פתוח \u206609:00–13:00\u2069.</p>", 0],
    ["a phone number in Hebrew", "rtl", "<p>טלפון +972501234567</p>", 1],
  ] as const) {
    test(what, async ({ page }) => {
      await page.setContent(html(dir, body));
      expect(await againstItsLanguage(page)).toHaveLength(found);
    });
  }
});

/** The page in English, loaded, with every text laid out by its own language. */
async function expectDrawnByLanguage(page: Page, entry: ScanEntry): Promise<void> {
  const target = `/en${(await resolvePath(page, entry)).replace(/^\/$/, "")}`;
  const reads = openReads(page);
  const res = await page.goto(target);
  expect(res?.status(), `${target} answers 200`).toBe(200);
  await expect(page.locator("h1, h2").filter({ visible: true }).first()).toBeVisible();
  await expectLoaded(page, reads, target);
  await expect(page.locator("html"), `${target} is in English`).toHaveAttribute("lang", "en");
  expect(await againstItsLanguage(page), `text laid out against its own language on ${target}`).toEqual([]);
  expect(await brokenWords(page), `${target} shows words, not a value the code lost`).toEqual([]);
  // English words are longer than the Hebrew the row was drawn for.
  await expect.poll(async () => (await readLabels(page)).faults, { message: `labels of ${target}` }).toEqual([]);
}

const turn = pageTurns();

test.describe("every public page in English, each text by its own language", () => {
  for (const entry of GUEST_PAGES) {
    const tonight = turn();

    test(entry.route, entry.details ?? {}, async ({ page }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- the nightly turn, not the product
      test.skip(!tonight(), NOT_TONIGHT);
      await expectDrawnByLanguage(page, entry);
    });
  }
});

for (const role of ["consumer", "producer"] as const) {
  test.describe(`every page in English, signed in as ${role}, each text by its own language`, () => {
    const reason = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gates on the login fixture and its password, not on the product (specs 12 and 25)
    test.skip(reason !== null, reason ?? "");

    test.use({ storageState: async ({}, use) => use(sessionOf(role)) });

    for (const entry of pagesOf(role)) {
      const tonight = turn();

      test(entry.route, entry.details ?? {}, async ({ page }) => {
        // eslint-disable-next-line playwright/no-skipped-test -- the nightly turn, not the product
        test.skip(!tonight(), NOT_TONIGHT);
        await expectDrawnByLanguage(page, entry);
        expect(new URL(page.url()).pathname, "still signed in").not.toMatch(/\/login$/);
        await keepRefreshedSession(page, role);
      });
    }
  });
}
