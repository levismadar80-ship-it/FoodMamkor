/**
 * MEH-2974 — the owner invite, end to end.
 *
 * THE FLOW UNDER TEST, in Sapir's words: she builds a business's page herself
 * through /admin, after written approval from its owner, and then hands it
 * over — often on Instagram or WhatsApp, with no email address on the link at
 * all. The owner opens it, SEES the page, types her own address and proves it
 * with a code, chooses a password, ticks the terms and the licensing
 * declaration, and lands in the dashboard of a page that her approval has
 * just published. She never sees the registration form.
 *
 * ─── WHERE THIS SPEC STOPS, and why ────────────────────────────────────────
 *
 * The browser journey here ends at the verification code, because **the code
 * exists only in an email this process cannot read**. It is minted inside the
 * request, stored as a sha256, and handed to a background task; no endpoint
 * returns it, by design — exposing one would hand every link holder a way to
 * skip the gate. So a browser cannot complete an acceptance, and the two
 * dishonest ways to make it look as if it could are both rejected:
 *
 *   * answering `POST …/accept` with a SUCCESS would leave a test that
 *     asserts nothing about the backend while reading like a full journey —
 *     a mock in a `flows/` spec, which is exactly the MEH-417 regression
 *     e2e/CLAUDE.md protects (the two requests answered here carry the
 *     backend's own refusal and ack; see «THE TWO ANSWERED REQUESTS»);
 *   * adding a test-only way to read the code would put a bypass of the
 *     feature's last gate into production for the convenience of a test.
 *
 * What the browser DOES own is tested here, the invite itself against the real
 * backend: the preview renders, the address is editable, the submit stays
 * refused until a code is live, the page sends the token and the typed address
 * and then the code, password and consents, and a refusal is shown with the
 * server's own words. The transaction on the far side —
 * the account, the consents, the publish, `/auth/me`, logging in with the
 * password she chose — is covered end to end by
 * `tests/test_producer_owner_invite.py` (105 tests), which can read the code
 * out of the mail the endpoint queues because it runs inside the process.
 *
 * ─── SCOPE, and why it is shaped this way ──────────────────────────────────
 *
 * **Setup runs through the admin API, the assertions run through the UI.** The
 * business and the invite are created with `authedContext("admin")`
 * (e2e/auth-fixture.ts) rather than by driving the admin forms, for the reason
 * spec 37 gives for its own leads: the subject here is the LINK and the page
 * it opens, not the admin create form, and a form round-trip per fixture is a
 * flake surface for something nobody is asserting. The admin PANEL is driven
 * through the UI in the one test whose subject is the panel.
 *
 * **That is not a mock (e2e/CLAUDE.md, "Distinguish a stub from a mock").**
 * Every request here reaches the real backend; the API context is a login
 * shortcut. The one `page.route` intercepts `POST /auth/check-password` — the
 * debounced strength check `PasswordInput` fires while typing — which
 * e2e/CLAUDE.md names verbatim as a stub rather than a mock (flows/29
 * precedent): removing it would change nothing about what any assertion here
 * measures.
 *
 * **This spec CREATES a real business and a real account, and cleans both up.**
 * Since MEH-2973 a PR run has its own throwaway backend, so the rows cost
 * nothing there; a staging push still runs against the shared Railway
 * backend, which is why `afterAll` deletes the business (which unlinks and
 * downgrades its owner — admin.py `admin_delete_producer`) and then the
 * account. Everything this file creates carries RUN_TAG, so a concurrent run
 * cannot collide with it. Acceptance cannot be deferred to pytest the way
 * spec 37 defers registration: the thing under test is precisely that the
 * BROWSER journey ends in the dashboard.
 *
 * ─── THE TWO ANSWERED REQUESTS (15/12/2026, MEH-4467) ──────────────────────
 *
 * `POST /auth/owner-invite/email-code` and `POST /auth/owner-invite/accept`
 * are answered in the test with the backend's own bodies (MEH-1968
 * exception; all three conditions hold for both):
 *   1. No backend behaviour is asserted at either step. The send's answer is
 *      the SAME ack for a free address, a taken one and a failed send, by
 *      design (no account-existence oracle). The accept is answered with the
 *      422 the backend gives when no code was ever asked for, the only answer
 *      a browser can get, since the code is unreadable (above). The spec
 *      asserts what the page SENDS, and what it does with the answer (moves
 *      to the code; shows the refusal verbatim and stays on the form).
 *   2. Both bodies are pinned word for word in pytest:
 *      `test_the_answer_is_byte_identical_for_a_free_and_a_taken_address`
 *      (the ack) and `test_no_code_at_all_is_422_and_writes_nothing` (the
 *      refusal, which also proves such an accept writes nothing), both in
 *      tests/_test_producer_owner_invite__p02.py.
 *   3. The real calls burn a shared resource: send-code is limited to 5/hour
 *      and accept to 10 per 15 minutes, per IP, and every run of the suite
 *      comes from one IP. The E2E burn-in (every changed spec ×10, desktop +
 *      mobile = 20 runs) passed its first 5 sends and failed the next 15 on
 *      PR #6611 (job 152642077071), on this test, which that PR did not
 *      change; the 20 accepts would have hit the second limit. The server
 *      limits stay as they are.
 * The invite page itself (lookup, preview) still comes from the real backend.
 *
 * SELECTORS: `data-testid` only (docs/E2E-LOCATORS.md). Hebrew copy is
 * asserted in two places: the «לא בתוקף» end state, read through the testid,
 * and the refusal, compared with the backend's own words (ACCEPT_NO_CODE).
 */
import fs from "node:fs";
import path from "node:path";

import type { APIRequestContext, Page, Route } from "@playwright/test";

import { authedContext } from "../auth-fixture";
import { layoutSettled } from "./_layout-settled";
import { ANSWERED_404_WAIT_MS, gotoAfterAnswered404 } from "./_answered-404";
import { expect, test } from "./_cloudinary-stub";
import he from "../../messages/he.json";

const AUTH_DIR = path.join(__dirname, "..", ".auth");
const ADMIN_STATE = path.join(AUTH_DIR, "admin.json");

/**
 * Copied from flows/30 and flows/37, the stricter of the repo's two guards.
 * Skips ONLY "provisioning was skipped by design" (no fixture AND no
 * password). A missing fixture WITH the password set is real breakage and
 * fails loud rather than hiding behind a skip.
 */
function skipUnlessProvisioned(): void {
  test.skip(
    !fs.existsSync(ADMIN_STATE) && !process.env.DEMO_ADMIN_PASSWORD,
    "no e2e/.auth/admin.json and DEMO_ADMIN_PASSWORD is unset — global-setup " +
      "skips QA auth provisioning on an unseeded localhost target " +
      "(global-setup.ts:105-112). Runs against a seeded target; see " +
      "frontend/e2e/CLAUDE.md.",
  );
}

/** Unique per run, so two runs in flight cannot collide on a slug or an email. */
const RUN_TAG = `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
// Spelled with "example" on purpose — see the same note in
// tests/test_producer_owner_invite.py. Long enough for the 12-character
// floor; this reaches the REAL password policy (HIBP included), so it also
// has to be a string nobody has ever actually used.
const OWNER_PASSWORD = "example-pw-meh2974";
// Same Cloudinary demo photo flows/19 and flows/22 use; flows/ stubs its bytes.
const TEST_IMAGE = "https://res.cloudinary.com/demo/image/upload/sample.jpg";

let admin: APIRequestContext;

/**
 * Every test owns its OWN business, invite and email address, and nothing is
 * shared between them but the admin context.
 *
 * `playwright.config.ts` sets `fullyParallel: true`, so tests in one file run
 * in parallel across workers and in no promised order. A spec that let test 2
 * consume the invite test 3 opens would pass or fail on scheduling — and the
 * specific trap here is that acceptance CREATES an account for the invited
 * address, after which any further invite to it is a 409 by design. One
 * business and one address per test removes the question instead of ordering
 * the answer.
 */
const created: { producers: string[]; emails: string[] } = { producers: [], emails: [] };

function freshEmail(slot: string): string {
  return `owner-invite-${slot}-${RUN_TAG}@example.com`;
}

// The ack the backend returns for EVERY send (producer_owner_invite.py,
// `ack` in send_owner_invite_email_code), copied, not invented.
const SEND_CODE_ACK = { detail: "אם הכתובת תקינה, הקוד בדרך" };

// The 422 body the backend returns for an accept with no code asked for
// (`_NO_CODE` in producer_owner_invite.py), copied, not invented.
const ACCEPT_NO_CODE = { detail: "צריך לבקש קוד אימות ולהזין אותו." };

/** Answers the page's send-code request with the real ack; returns what it sent. */
async function answerSendCode(page: Page): Promise<Array<{ token: string; email: string }>> {
  const sent: Array<{ token: string; email: string }> = [];
  await page.route("**/api/auth/owner-invite/email-code", async (route: Route) => {
    const { token, email } = route.request().postDataJSON() as { token: string; email: string };
    sent.push({ token, email });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(SEND_CODE_ACK) });
  });
  return sent;
}

/** Answers the page's accept with the backend's no-code 422; returns what it sent. */
async function answerAcceptNoCode(page: Page): Promise<Array<Record<string, unknown>>> {
  const sent: Array<Record<string, unknown>> = [];
  await page.route("**/api/auth/owner-invite/accept", async (route: Route) => {
    sent.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify(ACCEPT_NO_CODE) });
  });
  return sent;
}

/** The debounced strength check — a stub, see the header. */
async function stubPasswordCheck(page: Page): Promise<void> {
  await page.route("**/api/auth/check-password", (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, failures: [] }),
    }),
  );
}

/**
 * MEH-3550: open the invite form, and prove it opened.
 *
 * The edit page fetches the business, then renders the panel. A slow runner
 * can still be laying the page out (or re-render the panel after a reload)
 * when the click lands, and a click whose mouseup hits another element is
 * reported as done while the handler never ran (MEH-3449). So: wait for the
 * button to stop moving, click, and repeat the click until the form is on
 * screen. Only a lost click is retried: a click that DID open the form shows it
 * synchronously, so the form check passes on that same attempt. (The panel
 * renders the button only while closed, so a retry after a successful click
 * would fail on the click — that is why the form check sits in the same
 * attempt and not in a later one.)
 */
async function openInvite(page: Page): Promise<void> {
  const open = page.getByTestId("owner-invite-open");
  const form = page.getByTestId("owner-invite-form");
  await layoutSettled(open);
  await expect(async () => {
    await open.click({ timeout: 2_000 });
    await expect(form).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

async function createBusiness(
  slot: string,
  status: "approved" | "inactive" = "approved",
): Promise<{ id: string; name: string }> {
  const name = `מחלבת הבדיקה ${slot} ${RUN_TAG}`;
  const r = await admin.post("/api/admin/producers", {
    data: {
      name,
      city: "תל אביב",
      phone: "0501234567",
      // MEH-3883: every slot shares this phone on purpose; without the flag
      // the admin create answers 409 DUPLICATE_BUSINESS from the second slot.
      allow_duplicate: true,
      short_description: "עסק בדיקה אוטומטי",
      description: "נוצר ע״י ספק הבדיקות של MEH-2974 ונמחק בסוף הריצה.",
      category_ids: [],
      // MEH-3246: an invite needs a business that is complete enough to
      // publish — at least one photo (services/invite_gate.py, 422
      // otherwise; a licence number is not required since MEH-3026). The
      // photo is the one the other flows use.
      images: [TEST_IMAGE],
      // MEH-4467: a page created live says how customers get the goods
      // (services/admin_producer_writes.py, 422 admin_create_no_receiving);
      // the backend fixtures answer «בתיאום מראש» the same way (tests/conftest.py).
      by_arrangement: true,
    },
  });
  expect(r.status(), `admin create -> ${r.status()} ${await r.text()}`).toBeLessThan(300);
  const id = ((await r.json()) as { id: string }).id;
  created.producers.push(id);
  if (status !== "approved") {
    // `POST /admin/producers` always creates an approved business, so hidden
    // is reached the way the admin reaches it: the status toggle. Doing it
    // here rather than asserting on the default is what makes the «הדף יעלה
    // לאוויר באישור» half of the flow reachable at all.
    const hid = await admin.post(`/api/admin/producers/${id}/toggle-status`);
    expect(hid.status(), `hide -> ${hid.status()} ${await hid.text()}`).toBe(200);
    // Assert the LANDING state, not that a request succeeded: `toggle-status`
    // flips, so calling it on a row that was not approved would quietly hand
    // this spec the opposite status to the one it asked for.
    expect((await hid.json()).status, "toggle did not land on the asked status").toBe(
      status,
    );
  }
  return { id, name };
}

async function createInvite(producerId: string, email: string | null): Promise<string> {
  const r = await admin.post(`/api/admin/producers/${producerId}/owner-invite`, {
    data: {
      // `null` is the v3 case this spec cares about: the link is minted with no
      // address and nothing is mailed, which is how most of these invites are
      // actually handed over.
      email,
      name: "דנה הבדיקה",
      consent_confirmed: true,
      consent_note: `e2e ${RUN_TAG}`,
    },
  });
  expect(r.status(), `owner-invite -> ${r.status()} ${await r.text()}`).toBe(200);
  if (email) created.emails.push(email);
  const { invite_url } = (await r.json()) as { invite_url: string };
  // The backend builds this against ITS `frontend_url`, which on a seeded
  // staging target is not the origin Playwright drives. Only the token is
  // portable, so the path is rebuilt by the caller rather than followed.
  return invite_url.split("/owner-invite/")[1];
}

test.beforeAll(async () => {
  skipUnlessProvisioned();
  admin = await authedContext("admin");
});

test.afterAll(async () => {
  if (!admin) return;
  // Businesses first: deleting one unlinks and downgrades the account that
  // owns it (admin.py `admin_delete_producer`), and an owned account cannot
  // be removed cleanly before that.
  for (const id of created.producers) {
    await admin.delete(`/api/admin/producers/${id}`);
  }
  for (const email of created.emails) {
    const list = await admin.get("/api/admin/users", { params: { search: email } });
    if (!list.ok()) continue;
    const rows = (await list.json()) as Array<{ id: string; email: string }>;
    for (const row of rows.filter((u) => u.email === email)) {
      await admin.delete(`/api/admin/users/${row.id}`);
    }
  }
  await admin.dispose();
});

// The admin edit page authenticates in the BROWSER (lib/auth-context reads the
// token from localStorage), so this one test needs the admin storageState —
// the API context the rest of the file uses cannot log a PAGE in. Scoped to
// its own describe so the two public-page tests keep running as a stranger,
// which is what they are.
test.describe("owner invite — the admin panel", () => {
  test.use({ storageState: ADMIN_STATE });

  test("offers the invite on an approved business", async ({ page }) => {
    const business = await createBusiness("panel");
    await page.goto(`/he/admin/producers/${business.id}/edit?tab=owner`);
    const panel = page.getByTestId("owner-invite-panel");
    await expect(panel).toBeVisible({ timeout: 15_000 });
    // 0 invites × closed — the empty state, which is the one a conditional-UI
    // matrix most often leaves unspecified (CLAUDE.md § 5-state rule).
    await expect(page.getByTestId("owner-invite-empty")).toBeVisible();
    await expect(page.getByTestId("owner-invite-open")).toBeVisible();
    // The link box belongs to the render that follows a mint, and to no other.
    await expect(page.getByTestId("owner-invite-result")).toHaveCount(0);
    // 0 invites × OPEN: the form, and the warning that this page is ALREADY
    // live — the state the admin is told to fix before minting a link.
    await openInvite(page); // asserts the form is visible
    await expect(page.getByTestId("owner-invite-status-live")).toBeVisible();
    await expect(page.getByTestId("owner-invite-status-hidden")).toHaveCount(0);
  });

  test("on a hidden business it says the approval will publish the page", async ({
    page,
  }) => {
    const business = await createBusiness("panel-hidden", "inactive");
    await page.goto(`/he/admin/producers/${business.id}/edit?tab=owner`);
    await expect(page.getByTestId("owner-invite-panel")).toBeVisible({ timeout: 15_000 });
    await openInvite(page);
    // The other arm of the same matrix cell, and the one that proves the panel
    // renders at all on a hidden business — it was gated on `approved` until
    // the card's v3 revision, which would have made this flow unreachable.
    await expect(page.getByTestId("owner-invite-status-hidden")).toBeVisible();
    await expect(page.getByTestId("owner-invite-status-live")).toHaveCount(0);
  });

  test("mints a link with no address, and offers the message to copy", async ({
    page,
  }) => {
    const business = await createBusiness("panel-mint", "inactive");
    await page.goto(`/he/admin/producers/${business.id}/edit?tab=owner`);
    await expect(page.getByTestId("owner-invite-panel")).toBeVisible({ timeout: 15_000 });
    await openInvite(page);
    // The address field is left EMPTY on purpose: the submit must enable
    // without it since v3, which is the assertion this test exists for.
    await page.getByTestId("owner-invite-name").fill("דנה הבדיקה");
    await page.getByTestId("owner-invite-note").fill(`e2e ${RUN_TAG}`);
    await page.getByTestId("owner-invite-consent").check();
    await expect(page.getByTestId("owner-invite-submit")).toBeEnabled();
    await page.getByTestId("owner-invite-submit").click();

    // The link is shown exactly once, in the render that follows the mint.
    const url = page.getByTestId("owner-invite-url");
    await expect(url).toBeVisible({ timeout: 15_000 });
    await expect(url).not.toHaveValue("");
    await expect(page.getByTestId("owner-invite-copy-message")).toBeVisible();
    // Nothing was mailed, so the pending line must not claim it was.
    await expect(page.getByTestId("owner-invite-pending")).not.toContainText("@");
  });
});

test.describe("owner invite", () => {
  test("the owner sees the page, types an address and is asked for a code", async ({
    page,
  }) => {
    const business = await createBusiness("accept", "inactive");
    const email = freshEmail("accept");
    const token = await createInvite(business.id, null);
    await stubPasswordCheck(page);

    await page.goto(`/he/owner-invite/${token}`);

    // The token leaves the address bar before anything else happens — the
    // MEH-2324 rule, and the reason this page exists in two route folders.
    await expect(page).toHaveURL(/\/owner-invite(\?.*)?$/, { timeout: 15_000 });
    expect(page.url()).not.toContain(token);

    await expect(page.getByTestId("owner-invite-ready")).toBeVisible();
    await expect(page.getByTestId("owner-invite-title")).toContainText(business.name);
    // v3: she approves something she has SEEN.
    await expect(page.getByTestId("owner-invite-preview")).toBeVisible();
    await expect(page.getByTestId("owner-invite-preview-name")).toContainText(
      business.name,
    );
    // Minted with no address, so the field is empty and hers to fill.
    await expect(page.getByTestId("owner-invite-email")).toHaveValue("");

    // MEH-3662: one step at a time. Before a code is live only the address
    // and the send button are on screen — no code field, no password, no
    // submit — so nothing can be sent without a code.
    await expect(page.getByTestId("owner-invite-send-code")).toBeVisible();
    await expect(page.getByTestId("owner-invite-code")).toHaveCount(0);
    await expect(page.getByTestId("owner-invite-password")).toHaveCount(0);
    await expect(page.getByTestId("owner-invite-submit")).toHaveCount(0);

    // The send is answered here, not by the backend (MEH-1968 exception, all
    // three conditions — see the header «THE TWO ANSWERED REQUESTS»). Its real
    // answer is deliberately the same whatever happened on the far side, so
    // what this step owns is what the page SENDS and that it moves on.
    const sent = await answerSendCode(page);
    await page.getByTestId("owner-invite-email").fill(email);
    await page.getByTestId("owner-invite-send-code").click();
    await expect.poll(() => sent, { message: "the page never sent its code request" }).toEqual([
      { token, email },
    ]);
    await expect(page.getByTestId("owner-invite-code-sent")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("owner-invite-code")).toBeVisible();
    await expect(page.getByTestId("owner-invite-password")).toHaveCount(0);

    // The accept is answered here too (header «THE TWO ANSWERED REQUESTS»):
    // with the 422 a browser gets, since the code is unreadable. That the
    // backend writes nothing for such an accept is pinned in pytest
    // (test_no_code_at_all_is_422_and_writes_nothing). What the page owns:
    // it sends what she typed and agreed to, shows the refusal in the
    // server's own words, and stays on the form.
    const accepted = await answerAcceptNoCode(page);
    await page.getByTestId("owner-invite-code").fill("000000");
    await page.getByTestId("owner-invite-password").fill(OWNER_PASSWORD);
    await page.getByTestId("owner-invite-consent").check();
    await expect(page.getByTestId("owner-invite-submit")).toBeEnabled();
    await page.getByTestId("owner-invite-submit").click();
    await expect.poll(() => accepted.length, { message: "the page never sent its accept" }).toBe(1);
    expect(accepted[0]).toMatchObject({
      token,
      email,
      code: "000000",
      password: OWNER_PASSWORD,
      declaration_accepted: true,
      terms_accepted: true,
      // MEH-4821: left unticked, so nothing of hers may be posted.
      social_consent: false,
    });
    await expect(page.getByTestId("owner-invite-error")).toHaveText(ACCEPT_NO_CODE.detail, {
      timeout: 15_000,
    });
    await expect(page.getByTestId("owner-invite-form")).toBeVisible();
    expect(sent, "a second code request left the page").toHaveLength(1);
  });

  test("a hidden business is not on the site before its owner approves", async ({
    page,
  }) => {
    // The wait for the backend's answer comes on top of the usual budget.
    test.setTimeout(test.info().timeout + ANSWERED_404_WAIT_MS);
    const business = await createBusiness("hidden-public", "inactive");
    await createInvite(business.id, null);
    // The public page of a hidden business, opened as a stranger. This is the
    // card's «עסק inactive לא חוזר מאף endpoint ציבורי לפני הקבלה» at the
    // surface a person would actually reach it from.
    //
    // MEH-3024: /producer/<uuid> of a business the public API refuses now
    // answers a real 404 from middleware.js, rendered by the site-wide
    // not-found page (app/global-not-found.js), the same one /<slug> uses.
    // Before it answered 200 with the business-page not-found copy (measured
    // on production 13/11), so the status said nothing about «hidden».
    const api = await page.request.get(`/api/producers/${business.id}`);
    expect(api.status(), "the public API must not return a hidden business").toBe(404);
    // MEH-4718: runs 50160911473 (18/12) and 50425901515 (19/12) got 200 here
    // while the API above said 404. middleware.js gives up on a lookup after
    // 3 s, or skips it for 30 s after two, and lets the page render (its
    // documented fail-open). So the page is opened once that lookup has been
    // answered; a middleware that never answers 404 still fails, by name.
    const res = await gotoAfterAnswered404(page, `/he/producer/${business.id}`);
    expect(res?.status(), "a hidden business answers a real 404").toBe(404);
    await expect(page.locator("#main-content h1")).toHaveText(he.errors.not_found.heading, {
      timeout: 15_000,
    });
    await expect(page.getByText(business.name)).toHaveCount(0);
  });

  test("reopening the same link shows the not-valid state", async ({ page }) => {
    const business = await createBusiness("dead-link");
    const token = await createInvite(business.id, null);
    await stubPasswordCheck(page);
    await page.goto(`/he/owner-invite/${token}`);
    await expect(page.getByTestId("owner-invite-ready")).toBeVisible({ timeout: 15_000 });

    // Kill it the way the admin would: cancel the outstanding invite.
    const cancelled = await admin.delete(`/api/admin/producers/${business.id}/owner-invite`);
    expect(cancelled.status(), await cancelled.text()).toBe(200);

    // `clearCookies()` does NOT clear sessionStorage, so this does not do
    // what an earlier version of this comment said. It does not need to: the
    // stashed token IS the token under test, and it is now dead, so reading
    // it back gives the same 404 the URL would. Said plainly rather than
    // deleted, because the next reader will otherwise re-derive the same
    // wrong mechanism from the same line.
    await page.context().clearCookies();
    await page.goto(`/he/owner-invite/${token}`);
    await expect(page.getByTestId("owner-invite-invalid")).toBeVisible({ timeout: 15_000 });
  });
});
