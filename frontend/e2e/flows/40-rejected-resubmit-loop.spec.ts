/**
 * Module:   40-rejected-resubmit-loop
 * Spec:     MEH-2210 — the rejected → resubmit loop, end to end against the
 *           real backend: an admin rejects with a structured reason code, the
 *           owner dashboard renders the reason-driven banner (line + deep link
 *           + CTA + "שליחה 1 מתוך 3"), and the CTA reaches
 *           POST /producers/me/request-review.
 * Touches:  the seeded rejected business (backend/scripts/_seed_every_state.py):
 *           the admin writes its reason again, the same words each time.
 * Does NOT: drive the rejected → pending transition itself. The seeded business
 *           is not complete, so the gate (MEH-2120) answers the click with 422.
 *           The transition, the 3-resubmission cap and the admin ping are
 *           asserted in tests/test_producer_resubmit.py.
 * Runs:     with the examples (`--grep @example`), where example_links.py lets
 *           this owner sign in.
 * History:  MEH-2210 chunk C (creation). MEH-4467: it asked for a password the
 *           job never had and was skipped in every run since; by then a new
 *           sign-up could not be approved without its owner, so the business is
 *           no longer made here.
 */
import { EXAMPLE, EXAMPLE_LINKS } from "../axe-routes";
import { adminRole, authedContext } from "../auth-fixture";
import { expect, test } from "./_cloudinary-stub";
import { ownVisitor } from "./_own-visitor";

const OWNER = "state-rejected-owner@example.com";
const SLUG = "demo-state-rejected";

interface QueueProducer {
  id: string;
  slug: string | null;
  status: string;
  rejection_reason_code: string | null;
  resubmission_count: number;
}

// The link list exists only where example_links.py ran; without it nobody can sign in as this owner.
if (Object.keys(EXAMPLE_LINKS).length > 0) test.describe("Rejected → resubmit loop (MEH-2210)", () => {
  test.use({ extraHTTPHeaders: ownVisitor });

  test("admin rejects with a code → owner sees the reason-driven banner and the CTA reaches the endpoint", EXAMPLE, async ({ page }) => {
    const adminCtx = await authedContext(adminRole());
    try {
      // ── 1) the admin rejects with a structured code ───────────────────────
      const all = (await (await adminCtx.get("/api/admin/producers?status=rejected")).json()) as QueueProducer[];
      const producerId = all.find((p) => p.slug === SLUG)?.id;
      expect(producerId, "the seeded rejected business is in the admin list").toBeTruthy();
      const rejectRes = await adminCtx.post(`/api/admin/producers/${producerId}/reject`, {
        data: { preset_key: "missing_image", reason: "בדיקה אוטומטית" },
      });
      expect(rejectRes.ok(), `reject failed (${rejectRes.status()}): ${await rejectRes.text()}`).toBeTruthy();

      const rejected = (await (await adminCtx.get(`/api/admin/producers/${producerId}`)).json()) as QueueProducer;
      expect(rejected.status).toBe("rejected");
      expect(rejected.rejection_reason_code, "the preset key is persisted as the code").toBe("missing_image");
      expect(rejected.resubmission_count).toBe(0);

      // ── 2) the owner signs in; the page's own context keeps the cookie ────
      const loginRes = await page.request.post("/api/auth/login", {
        data: { email: OWNER, password: process.env.DEMO_OWNER_PASSWORD },
      });
      expect(loginRes.ok(), `owner login failed (${loginRes.status()}): ${await loginRes.text()}`).toBeTruthy();
      const { access_token: token } = (await loginRes.json()) as { access_token: string };
      await page.context().addInitScript(
        ({ jwt }) => {
          window.localStorage.setItem("token", jwt);
          window.localStorage.setItem("cookieConsent", "essential");
        },
        { jwt: token },
      );

      // ── 3) the banner, from REAL data (chunk B reads code + count) ────────
      await page.goto("/producer/dashboard");
      const banner = page.getByTestId("status-rejected-banner");
      await expect(banner).toBeVisible({ timeout: 20_000 });
      await expect(banner).toHaveAttribute("data-reason-code", "missing_image");
      const line = page.getByTestId("status-rejected-line");
      await expect(line).toHaveAttribute("data-code", "missing_image");
      await expect(page.getByTestId("status-rejected-fix-link")).toHaveAttribute(
        "href",
        /#images$/,
      );
      await expect(page.getByTestId("status-rejected-reason")).toContainText("בדיקה אוטומטית");
      await expect(page.getByTestId("status-rejected-caption")).toHaveText("שליחה 1 מתוך 3");
      // The three MEH-1355 generic tips must not be on the page (absence).
      await expect(page.getByText("הוסיפו תמונות ברורות של המוצרים")).toHaveCount(0);

      // ── 4) the CTA reaches the endpoint; the completeness gate answers ────
      // Her shop lacks details, so the server's 422 is the CORRECT answer
      // here and is rendered inline. This proves the
      // wiring (button → POST → detailToMessage), not the transition — see
      // the module header for where the transition is asserted.
      const reviewReq = page.waitForResponse(
        (r) => r.url().includes("/producers/me/request-review") && r.request().method() === "POST",
        { timeout: 15_000 },
      );
      await page.getByTestId("status-rejected-resubmit").click();
      const reviewRes = await reviewReq;
      expect(reviewRes.status(), "the gate refuses an incomplete shop with 422").toBe(422);
      await expect(page.getByTestId("status-rejected-error")).toBeVisible({ timeout: 10_000 });
      await expect(banner).toBeVisible();

      const after = (await (
        await adminCtx.get(`/api/admin/producers/${producerId}`)
      ).json()) as QueueProducer;
      expect(after.status).toBe("rejected");
      expect(after.resubmission_count, "a refused resubmit must not count").toBe(0);
    } finally {
      await adminCtx.dispose();
    }
  });
});
