import { expect, test } from "@playwright/test";
import { sweepPages } from "../sweep-pages";
import { assistantEntry, openAndCloseAssistant } from "./_assistant";

/**
 * MEH-4467 — one way into the assistant on every public page, at both widths,
 * and nothing drawn over it (Sapir 26/12/2026: how to stop the assistant's
 * faults at the root).
 *
 * Each of these was found by eye, one page at a time: the round button covered
 * content (23/12), /map and /favorites had no way in on a computer, the search
 * row showed only on a phone, and the floating button of the computer covered
 * the sign-up button of a workshop (29/12/2026, now in the top bar everywhere).
 * The pages come
 * from ../sweep-pages.ts, so a new page is checked at every width by itself.
 *
 * The business page is not here: it has its own entry, about that business
 * (02-search-producer.spec.ts).
 */
// /favorites is on the signed-in list of the site's pages, and opens for a guest too.
const PAGES = [...sweepPages("assistant"), "/favorites"];
const WIDTHS = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "computer", width: 1280, height: 800 },
];

// Every width is set here, so the phone project would only repeat the run.
test.beforeEach(({}, testInfo) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
  test.skip(testInfo.project.name !== "desktop", "one project is enough: the widths are set in the test");
});

for (const { name, width, height } of WIDTHS) {
  test.describe(`the assistant on a ${name}`, () => {
    test.use({ viewport: { width, height } });
    for (const path of PAGES) {
      test(`${path}: one way in, uncovered, and it opens`, async ({ page }) => {
        await page.goto(path, { waitUntil: "load" });
        const entry = assistantEntry(page);
        await expect(entry, "exactly one way in").toHaveCount(1, { timeout: 20_000 });
        // What a finger would hit at the middle of the button is the button.
        await expect
          .poll(
            () =>
              entry.evaluate((el) => {
                const box = el.getBoundingClientRect();
                const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
                return el.contains(hit) ? "the button" : `covered by ${hit?.tagName} ${hit?.getAttribute("data-testid") ?? ""}`;
              }),
            { timeout: 10_000 },
          )
          .toBe("the button");
        // One place at every width: the top bar, on the home page of a phone the search row.
        const top = await entry.evaluate((el) => el.getBoundingClientRect().top);
        // eslint-disable-next-line playwright/no-conditional-in-test -- the home page draws its own search row on a phone
        expect(top, "in the row of the search").toBeLessThan(path === "/" && name === "phone" ? height / 2 : 80);
        await expect(entry.getByText("עוזרת", { exact: true }), "the word beside the icon, from 1280px").toBeVisible({ visible: name === "computer" });
        await openAndCloseAssistant(page);
      });
    }
  });
}
