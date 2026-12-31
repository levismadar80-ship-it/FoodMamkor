/**
 * Module:   40-rejected-resubmit-loop
 * Spec:     MEH-2210: the rejected → resubmit loop, end to end on a real
 *           backend. The admin rejects with a structured reason code, the owner
 *           dashboard shows the banner of that reason (line, link to the fix,
 *           «שליחה 1 מתוך 3»), the owner sends again, and the business is back
 *           in the queue with one resubmission counted.
 * Touches:  opens ONE business on the PR run's own backend (_new-business.ts)
 *           and deletes it at the end; phone project only.
 * Does NOT: check the cap of 3 resubmissions or the admin ping: the route is
 *           limited to 3 an hour per address, so both are asserted in
 *           tests/test_producer_resubmit.py.
 * Related:  flows/19 (sent → approved → visible), RejectedBanner (every locator
 *           here is one of its data-testids).
 * History:  MEH-2210 chunk C (creation). Until 29/12/2026 it waited for
 *           SMOKE_ADMIN_* variables that no E2E job passes and was skipped in
 *           every run. It now has a verified phone (OTP_TEST_NUMBERS), so it
 *           walks the resend itself and not only its refusal.
 */
import { test, expect } from "./_cloudinary-stub";
import { authedContext } from "../auth-fixture";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND } from "./_delivery-days-shared";
import { closeBusiness, inQueue, openBusiness, sendForReview, type BusinessRow, type NewBusiness } from "./_new-business";

test.describe("Rejected → resubmit loop (MEH-2210)", () => {
  test("admin rejects with a code → the owner sees that reason and sends again → back in the queue", async ({ browser, baseURL }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the target, which the product cannot move: it opens a business, so it runs on the local backend of every PR run and never writes to staging
    test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project: one account and one phone, so one project opens the business
    test.skip(test.info().project.name !== "mobile" || test.info().repeatEachIndex > 0, "one business per run (codes and sends per hour); the nightly order walk runs the phone project");
    test.setTimeout(120_000);

    const admin = await authedContext("admin");
    let business: NewBusiness | null = null;
    const row = async (id: string) => (await (await admin.get(`/api/admin/producers/${id}`)).json()) as BusinessRow;

    try {
      business = await openBusiness(browser, admin, {
        origin: String(baseURL),
        account: "persona-buyer-21@example.com",
        phone: "0500000092",
        name: `בדיקת E2E-MEH2210-${Date.now()}`,
      });
      const page = await business.owner.newPage();
      await sendForReview(page);

      const reject = await admin.post(`/api/admin/producers/${business.id}/reject`, {
        data: { preset_key: "missing_image", reason: "בדיקה אוטומטית" },
      });
      expect(reject.ok(), `reject (${reject.status()}): ${await reject.text()}`).toBeTruthy();
      const rejected = await row(business.id);
      expect(rejected.status).toBe("rejected");
      expect(rejected.rejection_reason_code, "the preset key is kept as the code").toBe("missing_image");
      expect(rejected.resubmission_count).toBe(0);

      await page.reload();
      const banner = page.getByTestId("status-rejected-banner");
      await expect(banner).toBeVisible({ timeout: 20_000 });
      await expect(banner).toHaveAttribute("data-reason-code", "missing_image");
      await expect(page.getByTestId("status-rejected-line")).toHaveAttribute("data-code", "missing_image");
      await expect(page.getByTestId("status-rejected-fix-link")).toHaveAttribute("href", /#images$/);
      await expect(page.getByTestId("status-rejected-reason")).toContainText("בדיקה אוטומטית");
      await expect(page.getByTestId("status-rejected-caption")).toHaveText("שליחה 1 מתוך 3");
      // The three MEH-1355 general tips are not on the page next to the reason.
      await expect(page.getByText("הוסיפו תמונות ברורות של המוצרים")).toHaveCount(0);

      await page.getByTestId("status-rejected-resubmit").click();
      await expect(banner).toHaveCount(0, { timeout: 15_000 });
      expect(await inQueue(admin, "pending", business.id), "sent again, so it is back in the review queue").toBeTruthy();
      expect((await row(business.id)).resubmission_count).toBe(1);
    } finally {
      await closeBusiness(admin, business);
      await admin.dispose();
    }
  });
});
