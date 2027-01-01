import { test, expect, type Page } from "./_cloudinary-stub";
import { pickCity } from "./_pick-city";
import { checkSettled } from "./_check-settled";

/**
 * MEH-2923 chunk 1 — reproduce the pilot finding, NO fix.
 *
 * Pilot: category «ירקות», tick 2 of the 3 STORY checkboxes, click «הצטרפו» →
 * reached the «בדקו את תיבת המייל» screen with no message. The client gate
 * (RegisterProducerClient.jsx: farmerDeclarationRequired && !farmerConfirmed)
 * should stop that. This spec records what actually happens, per combination
 * of the box left unticked, and whether POST /auth/register/producer fired.
 *
 * Chunk 2 (server-side enforcement + its own record) is separate; whatever this
 * spec shows, the server must still enforce the grower declaration.
 */

const REGISTER_POST = "**/auth/register/producer";
// The declaration boxes only. MEH-3326 added an optional consent box to the
// same frame; it is not a declaration and never blocks the submit.
const DECLARATIONS = 'input[type="checkbox"]:not([data-testid="social-consent-checkbox"])';

// MEH-3488: the 20/11 first-attempt failure froze INSIDE the click (the call
// log stops at «performing click action» for 20 s) while the four sibling
// tests on the other worker ran in ~3 s each, and the first attempt took 11 s
// to reach the click (the retry: 1.3 s for the whole test). That reads as a
// stalled page, not a lost click; it did not reproduce locally in 450 runs.
// The trace was `on-first-retry` suite-wide, so a first-attempt failure had
// none — kept here, so a recurrence comes with the evidence. Since MEH-4450
// the config keeps the first failed attempt too; this line adds the retry's.
// Same signature seen again on this page: register-producer.spec.ts:142
// (PR #6070, MEH-4450).
test.use({ trace: "retain-on-failure" });

async function reachStory(page: Page) {
  await page.goto("/register/producer?way=form");
  await page.getByTestId("register-account-name").fill("טסט מגדלת");
  await page.getByTestId("register-account-email").fill(`farmer+${Date.now()}@mehamakor.online`);
  await page.getByTestId("register-account-password").fill("Abcdefgh1234");
  await page.getByTestId("register-account-next").click();
  await expect(page.getByTestId("register-frame-details")).toBeVisible();
  await page.getByTestId("register-details-name").fill("משק הבדיקה");
  await page.getByTestId("register-details-phone").fill("0501234567");
  await pickCity(page.getByTestId("register-details-city"), "תל אביב"); // MEH-3488: proves the pick landed
  await checkSettled(page.getByTestId("register-fulfilment-onsite"));
  await page.getByTestId("register-details-next").click();
  await expect(page.getByTestId("register-frame-category")).toBeVisible();
  await page.getByTestId("category-chip-3").click();
  // MEH-3656: CATEGORY is the last business frame — it carries the consent
  // boxes and «הצטרפו»; the story step left the business path.
}

test.describe("MEH-2923 grower declaration — 2 of 3 boxes on «ירקות»", () => {
  let posts: string[];

  test.beforeEach(async ({ page }) => {
    posts = [];
    await page.route("**/categories", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          { id: 1, name: "חלב וגבינות", slug: "dairy" },
          { id: 3, name: "ירקות", slug: "veg" },
        ]),
      }),
    );
    await page.route(REGISTER_POST, (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts.push(route.request().postData() || "");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ whatsapp_sent: true }),
      });
    });
  });

  test("three boxes are shown for «ירקות» (control: the grower box exists)", async ({ page }) => {
    await reachStory(page);
    await expect(page.getByTestId("register-frame-category").locator(DECLARATIONS)).toHaveCount(3);
  });

  for (const skip of [0, 1, 2]) {
    test(`box #${skip + 1} left unticked → no submit, a visible message`, async ({ page }) => {
      await reachStory(page);
      const boxes = await page.getByTestId("register-frame-category").locator(DECLARATIONS).all();
      for (const [i, cb] of boxes.entries()) if (i !== skip) await cb.check();
      await page.getByTestId("register-category-submit").click();
      const alert = page.getByTestId("register-frame-category").getByRole("alert");
      await expect(alert.first()).toBeVisible();
      // The bug was a LATE advance to the confirm screen and a late POST, so
      // the check needs a window after the alert, not just its first frame.
      // eslint-disable-next-line playwright/no-wait-for-timeout -- a late advance to confirm must NOT happen within the window
      await page.waitForTimeout(1500);
      await expect(page.getByTestId("register-frame-confirm"), "reached the inbox-check screen").toBeHidden();
      const confirm = false; // the line above held it hidden after the window
      const alertText = await alert.first().innerText();
      await page.screenshot({ path: `test-results/meh-2923-skip-${skip + 1}.png`, fullPage: false });
      console.log(`MEH-2923 skip#${skip + 1}: confirm=${confirm} posts=${posts.length} alert="${alertText}" body=${posts[0] || ""}`);
      expect(posts, "POST /auth/register/producer fired").toHaveLength(0);
    });
  }

  test("all three ticked → one POST that carries the grower line on its own (chunk 4)", async ({ page }) => {
    await reachStory(page);
    for (const cb of await page.getByTestId("register-frame-category").locator(DECLARATIONS).all()) await cb.check();
    await page.getByTestId("register-category-submit").click();
    await expect.poll(() => posts.length).toBe(1);
    const body = JSON.parse(posts[0]);
    expect(body.declaration_accepted).toBe(true);
    expect(body.farmer_declaration_accepted).toBe(true);
  });
});
