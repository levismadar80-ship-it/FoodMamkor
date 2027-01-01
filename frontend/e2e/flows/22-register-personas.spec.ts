import { test, expect } from "./_cloudinary-stub";
import { googleCodeClientReady, sendGoogleCode, stubCodeSwap, stubGoogleCodeClient } from "./_google-code-stub";
import { pickCity } from "./_pick-city";
import { authedContext } from "../auth-fixture";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND } from "./_delivery-days-shared";
import { checkSettled } from "./_check-settled";
import { postLogin } from "./_list-read";

/**
 * Spec:     22-register-personas
 * Purpose:  MEH-1274 registration persona matrix — the UI leg. Complements the
 *           backend leg (tests/test_register_personas.py) with the flows that
 *           can only be proven in a browser:
 *             P1 — full wizard → a draft in the admin's list → login → the
 *                  dashboard with what is still missing. From there to a live
 *                  page: flows/19.
 *             P2 — OAuth-409 surfaces a toast (GSI-stub, mirrors flows/10).
 *             P5 — abandon mid-wizard: the draft persists + the wizard resets
 *                  to its pre-flight entry on refresh / back (ACTUAL behaviour).
 * Touches:  P1 drives the REAL backend (no mocks) via the Next.js /api proxy —
 *           POST /auth/register/producer, GET /categories, admin JWT +
 *           GET/DELETE /admin/producers/*, POST /auth/login. It sits
 *           beside 19-publish-approve-visible and reuses its admin-driven
 *           pattern. P2/P5 are frontend-only (P2 stubs GSI + the OAuth route;
 *           P5 asserts localStorage draft state) so they need no backend.
 * Does NOT: edit spec 18 (mocked wizard) or spec 19 (publish→approve). The
 *           `adminLogin` helper WAS duplicated locally here; MEH-1858 replaced
 *           both copies with one shared authedContext() helper, rather
 *           than shared, to avoid touching either sibling spec.
 * History:  MEH-1274 (creation).
 *
 * P1 registers a real business, so it runs on the local backend of a PR or
 * merge-queue run, as the seeded demo admin. P2/P5 run wherever the frontend
 * is served. Selectors are the wizard's existing data-testids (docs/E2E-LOCATORS)
 * — no testid is added by this spec.
 */

// Unique-per-run identity: a shared RegisterAck response makes a re-registration
// idempotent (anti-enum), so a repeated email would silently create no producer
// and break reruns. The timestamp tag also makes any orphan trivial to sweep.
const uniqueEmail = (persona: number) =>
  `qa+persona${persona}-${Date.now()}@example.com`;

interface QueueProducer {
  id: string;
  name: string;
  slug: string | null;
  status: string;
}
interface Category {
  id: number;
  name: string;
}

// ===========================================================================
// P1 — full wizard → draft → login → dashboard checklist (REAL)
// ===========================================================================
test.describe("P1 — wizard → draft → login → dashboard (MEH-1274)", () => {
  // A visitor of its own: sign-in is limited to 5 a minute per address, and
  // every other spec of the run signs in from this computer.
  test.use({ extraHTTPHeaders: async ({}, use, info) => use({ "x-real-ip": `10.60.${info.parallelIndex}.${(Date.now() >> 3) % 250}` }) });

  test("a business registered through the wizard is a draft, and its owner signs in to the list of what is missing", async ({
    page,
    request,
  }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the target, which the product cannot move: it registers a business, so it runs on the local backend of every PR run and never writes to staging
    test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project: the wizard spends the 10-an-hour sign-up limit, so one project and one repeat; the nightly order walk runs the phone project
    test.skip(test.info().project.name !== "mobile" || test.info().repeatEachIndex > 0, "one sign-up per run");

    const tag = `E2E-MEH1274-${Date.now()}`;
    const producerName = `בדיקת פרסונה ${tag}`; // Hebrew ≥3 letters (MEH-555)
    const email = uniqueEmail(1);
    const password = `Meh1274Qa!${Date.now()}`; // ≥12, unique → clears HIBP/deny-list

    let producerId = "";
    // MEH-1858: an authenticated CONTEXT, not a bare token — _check_fingerprint
    // (auth.py:211-230) needs the __Secure-Fgp cookie storageState carries.
    const adminCtx = await authedContext("admin");

    try {
      // ── 0) A real category id from the live catalogue ──
      const catsRes = await request.get("/api/categories");
      expect(catsRes.ok(), `GET /categories failed (${catsRes.status()})`).toBeTruthy();
      const cats = (await catsRes.json()) as Category[];
      expect(cats.length, "no categories seeded on the target").toBeGreaterThan(0);
      const categoryId = cats[0].id;

      // ── 1) Drive the REAL 5-frame wizard (existing testids only) ──
      await page.goto("/register/producer?way=form");

      // ACCOUNT
      await expect(page.getByTestId("register-frame-account")).toBeVisible();
      await page.getByTestId("register-account-name").fill("בודקת פרסונה");
      await page.getByTestId("register-account-email").fill(email);
      await page.getByTestId("register-account-password").fill(password);
      await page.getByTestId("register-account-next").click();

      // DETAILS — name + phone + city (combobox inside the wrapper) + address
      await expect(page.getByTestId("register-frame-details")).toBeVisible();
      await page.getByTestId("register-details-name").fill(producerName);
      await page.getByTestId("register-details-phone").fill("0501234567");
      await pickCity(page.getByTestId("register-details-city"), "תל אביב"); // MEH-2241 chunk B: the gate needs a picked town, not typed text
      await checkSettled(page.getByTestId("register-fulfilment-onsite")); // MEH-2640: the address left DETAILS; the one required question took its place
      await page.getByTestId("register-details-next").click();

      // CATEGORY — pick the live category (no licence field at signup, Sapir 22/11).
      await expect(page.getByTestId("register-frame-category")).toBeVisible();
      await page.getByTestId(`category-chip-${categoryId}`).click();
      // MEH-3656: CATEGORY is the submitting frame — declarations, then submit.
      for (const cb of await page
        .getByTestId("register-frame-category")
        .getByRole("checkbox")
        .all()) {
        await cb.check();
      }
      await page.getByTestId("register-category-submit").click();

      // CONFIRM — non-upgrade inbox-check state (RegisterAck, no token)
      await expect(page.getByTestId("register-frame-confirm")).toBeVisible({
        timeout: 15_000,
      });

      // ── 2) Lands as a DRAFT, NOT in the review queue ──
      const drafts = (await (
        await adminCtx.get("/api/admin/producers?status=draft")
      ).json()) as QueueProducer[];
      const mine = drafts.find((p) => p.name === producerName);
      expect(mine, "wizard-registered producer not found in the draft list").toBeTruthy();
      producerId = mine!.id;
      expect(mine!.status).toBe("draft");

      // ── 3) She signs in with what she just chose, and lands on a draft:
      //       her business, with the list of what is still missing. ──
      // Not a fixture: this account did not exist a few lines ago (MEH-1858).
      const loginRes = await postLogin(page.request, { email, password });
      expect(loginRes.ok(), `producer login failed (${loginRes.status()})`).toBeTruthy();
      const token = (await loginRes.json()).access_token as string;
      await page.goto("/");
      await page.evaluate((t) => localStorage.setItem("token", t), token);

      await page.goto("/producer/dashboard");
      await expect(page.getByTestId("profile-completeness-card")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("completeness-email-resend")).toBeVisible();
    } finally {
      if (producerId) {
        await adminCtx.delete(`/api/admin/producers/${producerId}`).catch(() => {
          /* fail-open: orphan is tagged E2E-MEH1274-* and admin-sweepable */
        });
      }
      await adminCtx.dispose();
    }
  });
});

// ===========================================================================
// P2 — OAuth producer: a 409 surfaces a toast (Google stub, mirrors flows/10)
// ===========================================================================
test.describe("P2 — producer OAuth 409 surfaces a toast (MEH-1274)", () => {
  const DETAIL_MSG = "כבר יש עסק רשום בחשבון זה. היכנסו כדי לנהל אותו.";

  test("a 409 from the OAuth Step-0 endpoint shows the backend detail as a toast", async ({
    page,
  }) => {
    // MEH-3690: stand in for Google's popup and the code swap (mirrors flows/10).
    await stubGoogleCodeClient(page);
    await stubCodeSwap(page, "fake_id_token_for_test");

    await page.route("**/auth/register/producer/oauth", (route) =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ detail: DETAIL_MSG }),
      }),
    );

    await page.goto("/register/producer?way=form");
    await page.waitForLoadState("domcontentloaded");

    // Skip when the Google button is absent (NEXT_PUBLIC_GOOGLE_CLIENT_ID unset).
    test.skip(
      !(await googleCodeClientReady(page)),
      "NEXT_PUBLIC_GOOGLE_CLIENT_ID not configured in build env — Google button absent",
    );

    await sendGoogleCode(page, "fake_code_for_test");

    await expect(page.getByText(DETAIL_MSG)).toBeVisible({ timeout: 3000 });
    await page.waitForURL(/\/login(\?|$)/, { timeout: 5000 });
  });
});

// ===========================================================================
// P5 — abandon mid-wizard: draft persists + wizard resets on refresh/back
// ===========================================================================
test.describe("P5 — abandon mid-wizard keeps the draft (MEH-1274)", () => {
  const DRAFT_KEY = "producer_registration_draft";

  // MEH-2915: the draft carries the BUSINESS half only — `name`, `email` and
  // `password` are in DRAFT_OMITTED_FIELDS, so a fill that stops at frame 01
  // now leaves nothing resumable behind and there would be no draft to assert
  // on. The business name is typed on frame 02, and that is what these cells
  // follow across the reload / back-navigation. Subject unchanged: abandoning
  // mid-wizard keeps the draft.
  const BUSINESS_NAME = "משק הפרסונה";

  async function fillAccountAndAdvance(page: import("@playwright/test").Page, email: string) {
    await page.goto("/register/producer?way=form");
    await expect(page.getByTestId("register-frame-account")).toBeVisible();
    await page.getByTestId("register-account-name").fill("בודקת פרסונה");
    await page.getByTestId("register-account-email").fill(email);
    await page.getByTestId("register-account-password").fill("Abcdefgh1234");
    await page.getByTestId("register-account-next").click();
    await expect(page.getByTestId("register-frame-details")).toBeVisible();
    await page.getByTestId("register-details-name").fill(BUSINESS_NAME);
  }

  test("refresh mid-wizard: draft persists in localStorage and the draft is offered again", async ({
    page,
  }) => {
    const email = uniqueEmail(5);
    await fillAccountAndAdvance(page, email);

    // ACTUAL behaviour (RegisterProducerClient): every field write mirrors the
    // form to localStorage[DRAFT_KEY]; a fresh mount opens on the list
    // of ways to sign up and offers the draft there (Sapir 31/12).
    await page.reload();

    await expect(page.getByTestId("import-opener")).toBeVisible();
    await expect(page.getByTestId("register-draft-banner")).toBeVisible();
    // …but the draft survived the reload with the entered email.
    const draft = await page.evaluate((k) => localStorage.getItem(k), DRAFT_KEY);
    expect(draft, "draft must persist across a mid-wizard reload").toBeTruthy();
    expect(draft as string).toContain(BUSINESS_NAME);
    expect(draft as string, "and it does not carry the person").not.toContain(email);
  });

  test("back after leaving: returning to the wizard still shows the entry with the draft intact", async ({
    page,
  }) => {
    const email = uniqueEmail(5);
    await fillAccountAndAdvance(page, email);

    // Leave the wizard, then browser-back to it.
    await page.goto("/");
    await page.goBack();
    await page.waitForLoadState("domcontentloaded");

    // The wizard entry is shown again (fresh mount) and the draft is still there.
    await expect(page.getByTestId("import-opener")).toBeVisible();
    await expect(page.getByTestId("register-draft-banner")).toBeVisible();
    const draft = await page.evaluate((k) => localStorage.getItem(k), DRAFT_KEY);
    expect(draft as string).toContain(BUSINESS_NAME);
    expect(draft as string, "and it does not carry the person").not.toContain(email);
  });
});
