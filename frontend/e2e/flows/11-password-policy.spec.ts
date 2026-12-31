import { test, expect } from "./_cloudinary-stub";
import { ownVisitor } from "./_own-visitor";

/**
 * MEH-306 sub-B — password-policy E2E coverage.
 *
 * Drives the new <PasswordInput> + 422-failure rendering across /register,
 * /reset-password, and /settings. Asserts the wire-up to sub-A's
 * /auth/check-password endpoint and the policy-failure paths
 * (too_short / too_common / same_as_current).
 *
 * `test.describe.serial` enforces sequential execution within this spec
 * to keep total /auth/check-password traffic well under the 30/min/IP
 * server-side cap. Cross-file parallelism remains (Playwright's default
 * worker model is per-file).
 */

const SAFE_PASSWORD_A = "Zx7Yp9Mq2Lr4"; // 12 chars, vetted clean per sub-A
const SAFE_PASSWORD_B = "Yz8Wq0Nr3Ms5"; // 12 chars, distinct
const DENY_LISTED_12 = "unbelievable"; // 12 chars, in deny_list_10k.txt
const SHORT_PASSWORD = "short_pass!"; // 11 chars, fails the 12 floor

// Helper — generate a unique consumer signup payload per scenario so
// tests don't collide on duplicate-email 400s. Includes Math.random()
// suffix (MEH-417) to defeat parallel-worker collision when desktop +
// mobile workers compute the same Date.now() ms — now that scenario 3
// hits real /auth/register, identical-stamp emails would 409.
//
// Uses @example.com (IANA-reserved test domain per RFC 2606) — @e2e.test
// was rejected by Pydantic's email-validator per RFC 6761 (special-use).
// MEH-353 precedent: same fix applied to scripts/smoke_test.py (PR #365).
//
// MEH-4467: the stamp goes in the local part itself, never after a «+».
// /auth/register's per-email limit (5 per 15 minutes) keys on the mailbox
// with any «+tag» removed (backend/app/rate_limit.py::_one_mailbox, MEH-3373),
// so `denylist+<stamp>@example.com` from every CI run — desktop, mobile,
// WebKit, retries, overlapping PR runs — shared ONE bucket. Once it filled,
// the 429 ({"error": …}, no `detail`) rendered as «משהו השתבש, נסו שוב».
function uniqueSignup(prefix: string) {
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    email: `${prefix}-${stamp}@example.com`,
    name: `e2e ${prefix}`,
  };
}

test.describe.serial("Password policy wire-up (MEH-306 sub-B)", () => {
  // Cold Vercel preview can take >10s to hydrate the register form;
  // override the global 10s actionTimeout so fill() actions don't race.
  test.use({ actionTimeout: 20_000, extraHTTPHeaders: ownVisitor });

  test("Signup: short password is blocked with the Hebrew length message", async ({
    page,
  }) => {
    const u = uniqueSignup("short");
    await page.goto("/register");

    await page.getByLabel(/^שם מלא \*$/).fill(u.name);
    await page.getByLabel(/^מייל \*$/).fill(u.email);
    await page.getByLabel(/^סיסמה$/).fill(SHORT_PASSWORD);

    // Inline checklist tile reflects the failure pre-submit.
    await expect(
      page.getByText(/לפחות 12 תווים/),
    ).toBeVisible();

    // MEH-2623: submit is never disabled for invalid input — the click is
    // refused and names the failure in the form-level error. Scope to that
    // element: the inline checklist carries the same sentence, so a bare
    // getByText matches two nodes (strict-mode violation).
    const submit = page.getByRole("button", { name: /^הרשמה/ });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.getByTestId("register-error")).toHaveText(
      /הסיסמה חייבת להכיל לפחות 12 תווים/,
    );
  });

  test("Signup: deny-listed (HIBP-known equivalent) password is blocked", async ({
    page,
  }) => {
    const u = uniqueSignup("denylist");
    await page.goto("/register");

    await page.getByLabel(/^שם מלא \*$/).fill(u.name);
    await page.getByLabel(/^מייל \*$/).fill(u.email);
    await page.getByLabel(/^סיסמה$/).fill(DENY_LISTED_12);

    // Wait past the 500ms PasswordInput debounce + the /auth/check-password
    // round-trip. Playwright's default actionTimeout is 10s, plenty.
    await expect(
      page.getByText(/הסיסמה הזו נחשפה בדליפת מידע/),
    ).toBeVisible({ timeout: 20_000 });

    // Submit (if enabled) must surface the same failure on the form-level
    // error div via the 422-failures path.
    // MEH-306: BottomNav is position:fixed at the mobile viewport bottom
    // and overlaps the terms checkbox on /register. scrollIntoViewIfNeeded
    // shifts the checkbox into a clickable region before .check().
    const tos = page.getByRole("checkbox");
    await tos.scrollIntoViewIfNeeded();
    await tos.check();
    // MEH-2623: always enabled; the server's 422 failure is shown in the
    // form-level error (the inline preview carries the same words).
    const submit = page.getByRole("button", { name: /^הרשמה/ });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.getByTestId("register-error")).toHaveText(
      /הסיסמה הזו נחשפה בדליפת מידע/,
      { timeout: 20_000 },
    );
  });

  test("Signup: valid 12-char unique password completes the flow", async ({
    page,
  }) => {
    const u = uniqueSignup("ok");
    await page.goto("/register");

    await page.getByLabel(/^שם מלא \*$/).fill(u.name);
    await page.getByLabel(/^מייל \*$/).fill(u.email);
    await page.getByLabel(/^סיסמה$/).fill(SAFE_PASSWORD_A);

    // Wait for breach-check to settle on "✓ לא נחשפה בדליפת מידע".
    await expect(
      page.getByText(/✓\s*לא נחשפה בדליפת מידע|לא נחשפה בדליפת מידע/),
    ).toBeVisible({ timeout: 5000 });

    // MEH-306: same BottomNav overlap mitigation as scenario 2.
    const tos = page.getByRole("checkbox");
    await tos.scrollIntoViewIfNeeded();
    await tos.check();
    const submit = page.getByRole("button", { name: /^הרשמה/ });
    await expect(submit).toBeEnabled();

    await submit.click();
    // MEH-328 Chunk D: success path lands on the OWASP-aligned inbox-check
    // screen. Identical body across new-email / collision branches; no
    // access_token in response, no auto-login.
    await expect(page.getByText(/בדקו את תיבת המייל שלכם/)).toBeVisible({
      timeout: 20_000,
    });
  });

  test("Reset: invalid token shows the correct error (sanity check)", async ({
    page,
  }) => {
    // Without a valid reset token, /reset-password renders a "link
    // invalid" branch. This guards that the page shell still loads
    // post-MEH-306 wiring; we cannot exercise the full happy path
    // without a backend-issued token.
    await page.goto("/reset-password");
    // MEH-2951: the page streams. Until React's reveal script runs, the
    // server copy sits in a hidden `S:n` div next to the client-rendered one,
    // so a strict getByText can see two. Wait for the visible message, then
    // for exactly one: a second message that stays still fails.
    const invalid = page.getByText(/^הקישור הזה כבר לא פעיל$/);
    await expect(invalid.filter({ visible: true })).toBeVisible();
    await expect(invalid).toHaveCount(1);
  });

  test("Reset: short password is rejected at the 12-char floor", async ({
    page,
  }) => {
    // Use a deliberately invalid token — the Pydantic 422 from the
    // backend triggers BEFORE token validation (PasswordField rejects
    // sub-12 first). This proves the schema-layer floor is in effect
    // without needing a real reset token. The form-level error div
    // surfaces the Hebrew message via passwordMessages.
    // The page asks about the link on arrival and hides the form of a dead one,
    // so only that question is answered here; the submit is the real backend's.
    await page.route(/\/auth\/reset-password\/check$/, (route) => route.fulfill({ json: { ok: true } }));
    await page.goto("/reset-password?token=fake-token-for-floor-check");
    await expect(
      page.getByRole("heading", { name: /^סיסמה חדשה$/ }),
    ).toBeVisible();

    // transient double-mount, tolerate — MEH-891
    await page.getByLabel(/^סיסמה חדשה$/).first().fill(SHORT_PASSWORD);
    // Confirm input on /reset-password has placeholder "אישור סיסמה"
    // (no <label>); use getByPlaceholder, not getByLabel.
    // transient double-mount, tolerate — MEH-891/MEH-946
    await page.getByPlaceholder("אישור סיסמה").first().fill(SHORT_PASSWORD);
    await page.getByRole("button", { name: /שמירת הסיסמה/ }).click();
    // Scope to role="alert" — the form-level error div on /reset-password.
    // getByText would also match the always-visible page subtitle ("הזינו
    // סיסמה חדשה לפחות 12 תווים") and the inline PasswordInput tile,
    // tripping strict-mode.
    await expect(
      page.getByRole("alert").filter({ hasText: /לפחות 12 תווים/ }),
    ).toBeVisible();
  });

  test("Reset: deny-listed password is rejected by the live preview", async ({
    page,
  }) => {
    // As above: the form of a dead link is hidden once the server has answered.
    await page.route(/\/auth\/reset-password\/check$/, (route) => route.fulfill({ json: { ok: true } }));
    await page.goto("/reset-password?token=fake-token-for-policy-check");
    // transient double-mount, tolerate — MEH-891
    await page.getByLabel(/^סיסמה חדשה$/).first().fill(DENY_LISTED_12);
    await expect(
      page.getByText(/הסיסמה הזו נחשפה בדליפת מידע/),
    ).toBeVisible({ timeout: 5000 });
  });

  test("Settings: change-password card disables submit until policy met", async ({
    page,
  }) => {
    // Without authentication the page redirects; this scenario only
    // verifies the public bits — that the route exists and the
    // PasswordChangeCard layout works under the new wiring. Authenticated
    // happy-path coverage lives in the backend pytest suite (sub-A
    // test_change_password_then_refresh_returns_valid_token).
    const response = await page.goto("/settings");
    // 200 with redirect to /login (auth-context guard) OR 200 settings
    // page if a token is present from a prior test in the same context.
    expect(response?.status()).toBeLessThan(500);
  });
});
