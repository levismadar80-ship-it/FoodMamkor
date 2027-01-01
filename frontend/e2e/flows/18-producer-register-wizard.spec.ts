import { test, expect } from "./_cloudinary-stub";
import { pickCity } from "./_pick-city";
import { checkSettled } from "./_check-settled";

/**
 * MEH-866 — producer-register wizard end-to-end (the rendered flow).
 *
 * Selectors are `data-testid`-based per docs/E2E-LOCATORS.md (MEH-495):
 * new E2E specs locate via getByTestId so Hebrew copy / i18n sweeps can't
 * silently break them. The matching testids were added to the wizard frames
 * in this same PR (RegisterProducerClient.jsx — testid-only, additive).
 *
 * // MEH-360: this spec RUNS on the Vercel preview deploy (in CI / by Sapir),
 * not in the CC sandbox — envoy denies the preview + *.up.railway.app there.
 *
 * Complements the vitest layer (__tests__/RegisterProducerClient-01/-02.test.jsx),
 * which pins nav + submit-body shape + char-count with mocks. This spec drives
 * the REAL rendered 5-frame wizard (MEH-847 nav · MEH-853 city/address ·
 * MEH-860 tagline) from ACCOUNT → CONFIRM and asserts the non-upgrade success
 * state. The CategorySelector card is selected via its data-testid
 * (`category-chip-<id>`, added in MEH-984) — fully testid-based now.
 */

const REGISTER_POST = "**/auth/register/producer";

test.describe("Producer register wizard (5-frame)", () => {
  test.beforeEach(async ({ page }) => {
    // Categories for the CATEGORY frame (CategorySelector → GET /categories).
    await page.route("**/categories", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          // MEH-2139: CategorySelector keys the POPULAR grid by `slug`, not by the
          // Hebrew name — a slug-less stub renders no chip at all.
          { id: 1, name: "חלב וגבינות", slug: "dairy" },
          { id: 2, name: "לחמים ואפייה", slug: "bread" },
        ]),
      }),
    );
    // Non-upgrade ack: 200 with NO access_token → CATEGORY submit → CONFIRM
    // (inbox-check screen, didUpgrade === false).
    await page.route(REGISTER_POST, (route) => {
      if (route.request().method() !== "POST") return route.continue();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ whatsapp_sent: true }),
      });
    });
  });

  // Sapir 22/12: the phone's own Back (browser button, iPhone swipe) returns
  // to the previous step with what was typed, instead of leaving the sign-up.
  test("the phone's Back walks the steps back, keeping what was typed", async ({ page }) => {
    // Through the front door: the list of ways, then «אמלא בעצמי» (Sapir 31/12).
    await page.goto("/register/producer");
    await page.getByTestId("import-way-self").click();
    await expect(page.getByTestId("register-frame-account")).toBeVisible();
    await page.getByTestId("register-account-name").fill("טסט בדיקה");
    await page.getByTestId("register-account-email").fill(`back+${Date.now()}@mehamakor.online`);
    await page.getByTestId("register-account-password").fill("Abcdefgh1234");
    await page.getByTestId("register-account-next").click();
    await expect(page.getByTestId("register-frame-details")).toBeVisible();
    await page.getByTestId("register-details-name").fill("העסק שלי");
    await page.getByTestId("register-details-phone").fill("0501234567");
    await pickCity(page.getByTestId("register-details-city"), "תל אביב");
    await checkSettled(page.getByTestId("register-fulfilment-onsite"));
    await page.getByTestId("register-details-next").click();
    await expect(page.getByTestId("register-frame-category")).toBeVisible();

    await page.goBack();
    await expect(page.getByTestId("register-frame-details")).toBeVisible();
    await expect(page.getByTestId("register-details-name")).toHaveValue("העסק שלי");
    await page.goBack();
    await expect(page.getByTestId("register-frame-account")).toBeVisible();
    await expect(page.getByTestId("register-account-name")).toHaveValue("טסט בדיקה");
    await page.goBack();
    await expect(page.getByTestId("import-opener")).toBeVisible();
    expect(new URL(page.url()).pathname).toMatch(/\/register\/producer$/);

    // The screen's own «חזרה» adds no entry: after it, the phone's Back
    // leaves no step behind to land on twice.
    await page.getByTestId("import-way-self").click();
    await expect(page.getByTestId("register-account-name")).toHaveValue("טסט בדיקה");
    await page.getByTestId("register-account-next").click();
    await expect(page.getByTestId("register-frame-details")).toBeVisible();
    await page.getByTestId("register-details-back").click();
    await expect(page.getByTestId("register-frame-account")).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get("step")).toBeNull();
  });

  test("ACCOUNT → DETAILS → CATEGORY → CONFIRM (new-registration path, MEH-3656)", async ({ page }) => {
    await page.goto("/register/producer?way=form");

    // ── ACCOUNT ──
    await expect(page.getByTestId("register-frame-account")).toBeVisible();
    // MEH-960: hero pitch is visible while filling the wizard (steps 1-4)…
    await expect(page.getByTestId("register-hero-heading")).toBeVisible();
    await page.getByTestId("register-account-name").fill("טסט בדיקה");
    await page.getByTestId("register-account-email").fill(`wizard+${Date.now()}@mehamakor.online`);
    await page.getByTestId("register-account-password").fill("Abcdefgh1234"); // ≥12 (passwordValid)
    await page.getByTestId("register-account-next").click();

    // ── DETAILS (frame 01) — producer_name + phone + city + address ──
    await expect(page.getByTestId("register-frame-details")).toBeVisible();
    await page.getByTestId("register-details-name").fill("העסק שלי");
    await page.getByTestId("register-details-phone").fill("0501234567");
    // city: CitySearch (out of scope) owns the input; testid is on the parent
    // wrapper, so reach the role="combobox" input inside it.
    await pickCity(page.getByTestId("register-details-city"), "תל אביב"); // MEH-2241 chunk B: the gate needs a picked town, not typed text
    await checkSettled(page.getByTestId("register-fulfilment-onsite")); // MEH-2640: the address left DETAILS; the one required question took its place
    await page.getByTestId("register-details-next").click();

    // ── CATEGORY (frame 02) — pick a license-required card ──
    // MEH-984: chip selected by stable data-testid (category-chip-<id>); the
    // beforeEach mock pins id 1 to a license-required category (Milk & Cheese).
    await expect(page.getByTestId("register-frame-category")).toBeVisible();
    await page.getByTestId("category-chip-1").click(); // MEH-984: stable testid (mock id 1 = license-required category)

    // ToS + binding declaration (non-agri → no farmer checkbox). Check all shown.
    for (const cb of await page.getByTestId("register-frame-category").getByRole("checkbox").all()) {
      await cb.check();
    }
    await page.getByTestId("register-category-submit").click();

    // ── CONFIRM (frame, non-upgrade) — inbox-check success state ──
    // testid assertion (not getByText) so the /בדקי/ heading-vs-body
    // strict-mode ambiguity can't resurface on copy edits.
    await expect(page.getByTestId("register-frame-confirm")).toBeVisible({ timeout: 10_000 });
    // MEH-960: …and hidden on CONFIRM, so it doesn't double up with the
    // success-screen heading (the bug this guard fixes).
    await expect(page.getByTestId("register-hero-heading")).toBeHidden();
  });

  // MEH-886: assert the MEH-883 error-state a11y wirings on the real DOM —
  // ACCOUNT stepError + STORY submit error as role="alert", and the phone
  // field's aria-invalid + aria-describedby (inline as-you-type).
  test("error states expose ARIA (role=alert + phone aria-invalid/describedby)", async ({ page }) => {
    await page.goto("/register/producer?way=form");

    // ── ACCOUNT: invalid email → stepError announced as role="alert" ──
    await expect(page.getByTestId("register-frame-account")).toBeVisible();
    await page.getByTestId("register-account-name").fill("טסט בדיקה");
    await page.getByTestId("register-account-email").fill("not-an-email");
    await page.getByTestId("register-account-password").fill("Abcdefgh1234");
    await page.getByTestId("register-account-next").click();
    // Scope under the frame testid — Next.js injects a doc-root
    // <div role="alert" id="__next-route-announcer__"> that would otherwise
    // make a bare getByRole("alert") ambiguous (strict-mode).
    await expect(page.getByTestId("register-frame-account").getByRole("alert")).toBeVisible(); // stepError
    await expect(page.getByTestId("register-frame-account")).toBeVisible(); // gate blocked
    await expect(page.getByTestId("register-frame-details")).toBeHidden(); // did NOT silently advance

    // fix the email → advance to DETAILS
    await page.getByTestId("register-account-email").fill(`wizard+${Date.now()}@mehamakor.online`);
    await page.getByTestId("register-account-next").click();

    // ── DETAILS: invalid phone → aria-invalid + aria-describedby → the error id ──
    await expect(page.getByTestId("register-frame-details")).toBeVisible();
    const phone = page.getByTestId("register-details-phone");
    await page.getByTestId("register-details-name").fill("העסק שלי");
    await phone.fill("12"); // invalid IL number
    await expect(phone).toHaveAttribute("aria-invalid", "true");
    await expect(phone).toHaveAttribute("aria-describedby", "register-phone-error");
    await expect(page.locator("#register-phone-error")).toBeVisible();
    await phone.fill("0501234567"); // valid → wiring clears
    await expect(phone).not.toHaveAttribute("aria-invalid");

    // advance DETAILS → CATEGORY, the submitting frame (MEH-3656)
    await pickCity(page.getByTestId("register-details-city"), "תל אביב"); // MEH-2241 chunk B: the gate needs a picked town, not typed text
    await checkSettled(page.getByTestId("register-fulfilment-onsite")); // MEH-2640: the address left DETAILS; the one required question took its place
    await page.getByTestId("register-details-next").click();
    await page.getByTestId("category-chip-1").click(); // MEH-984: stable testid (mock id 1 = license-required category)

    // ── CATEGORY: submit WITHOUT the declarations → submit error as role="alert" ──
    await page.getByTestId("register-category-submit").click();
    await expect(page.getByTestId("register-frame-category").getByRole("alert")).toBeVisible(); // submit-gate error
    await expect(page.getByTestId("register-frame-category")).toBeVisible(); // still on CATEGORY (blocked)
    await expect(page.getByTestId("register-frame-confirm")).toBeHidden(); // did NOT silently advance to CONFIRM
  });

  // Sapir 23/12: one click marks every missing item, in each step. The email
  // message appears on blur, which is the same press that hits «הבא»: the
  // button must not move under it, so the press still counts.
  test("one click marks everything missing in each step", async ({ page }) => {
    await page.goto("/register/producer?way=form");
    const account = page.getByTestId("register-frame-account");
    const next = page.getByTestId("register-account-next");
    const email = page.getByTestId("register-account-email");
    await expect(account).toBeVisible();
    await expect(account.getByRole("alert")).toHaveCount(0);
    await email.fill("not-an-email");
    const before = await next.boundingBox();
    await email.blur();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    expect((await next.boundingBox())?.y).toBeCloseTo(before?.y ?? -1, 0);

    await next.click();
    for (const id of ["name", "email", "password"]) {
      await expect(page.getByTestId(`register-account-${id}`)).toHaveAttribute("aria-invalid", "true");
    }
    await expect(account.getByRole("alert")).toHaveText("3 פרטים חסרים או לא תקינים");
    await expect(page.getByTestId("register-account-name")).toBeFocused();

    await page.getByTestId("register-account-name").fill("טסט בדיקה");
    await email.fill(`wizard+${Date.now()}@mehamakor.online`);
    await page.getByTestId("register-account-password").fill("Abcdefgh1234");
    await expect(account.getByRole("alert")).toHaveCount(0);
    await next.click();

    const details = page.getByTestId("register-frame-details");
    await expect(details).toBeVisible();
    await page.getByTestId("register-details-next").click();
    await expect(details.getByRole("alert")).toHaveText("4 פרטים חסרים או לא תקינים");
    await expect(page.getByTestId("register-fulfilment-error")).toBeVisible();
    await page.getByTestId("register-details-name").fill("העסק שלי");
    await page.getByTestId("register-details-phone").fill("0501234567");
    await pickCity(page.getByTestId("register-details-city"), "תל אביב");
    await checkSettled(page.getByTestId("register-fulfilment-onsite"));
    await page.getByTestId("register-details-next").click();

    const category = page.getByTestId("register-frame-category");
    await expect(category).toBeVisible();
    await page.getByTestId("register-category-submit").click();
    await expect(category.getByRole("alert")).toHaveText("3 פרטים חסרים או לא תקינים");
    await expect(page.getByTestId("register-category-error")).toBeVisible();
    await expect(page.getByTestId("register-consent-terms")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("register-consent-declaration")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#register-category-selector")).toBeFocused();
  });

  // Sapir 22/11: signup asks no licence number — the dashboard does. A
  // licence-required category submits with no licence field and no opt-in.
  test("a licence-required category submits with no licence field", async ({ page }) => {
    await page.goto("/register/producer?way=form");

    // ACCOUNT → DETAILS
    await expect(page.getByTestId("register-frame-account")).toBeVisible();
    await page.getByTestId("register-account-name").fill("טסט בדיקה");
    await page.getByTestId("register-account-email").fill(`wizard+${Date.now()}@mehamakor.online`);
    await page.getByTestId("register-account-password").fill("Abcdefgh1234");
    await page.getByTestId("register-account-next").click();

    // DETAILS → CATEGORY
    await expect(page.getByTestId("register-frame-details")).toBeVisible();
    await page.getByTestId("register-details-name").fill("העסק שלי");
    await page.getByTestId("register-details-phone").fill("0501234567");
    await pickCity(page.getByTestId("register-details-city"), "תל אביב"); // MEH-2241 chunk B: the gate needs a picked town, not typed text
    await checkSettled(page.getByTestId("register-fulfilment-onsite")); // MEH-2640: the address left DETAILS; the one required question took its place
    await page.getByTestId("register-details-next").click();

    // CATEGORY: pick a license-required category.
    await expect(page.getByTestId("register-frame-category")).toBeVisible();
    await page.getByTestId("category-chip-1").click(); // MEH-984: stable testid (mock id 1 = license-required category)

    await expect(page.getByTestId("register-category-license")).toHaveCount(0);
    await expect(page.getByTestId("register-license-pending-optin")).toHaveCount(0);
    const consent = page.getByTestId("register-frame-category").locator('input[type="checkbox"]');
    await expect(consent).not.toHaveCount(0);
    for (const cb of await consent.all()) await cb.check();

    const posted = page.waitForRequest((r) => r.url().includes("/auth/register") && r.method() === "POST");
    await page.getByTestId("register-category-submit").click();
    expect((await posted).postDataJSON()).toMatchObject({ license_pending: true });
    await expect(page.getByTestId("register-frame-confirm")).toBeVisible({ timeout: 10_000 });
  });
});
