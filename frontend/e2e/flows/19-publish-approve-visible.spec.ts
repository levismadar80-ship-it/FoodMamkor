import { test, expect } from "./_cloudinary-stub";
import { authedContext } from "../auth-fixture";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND } from "./_delivery-days-shared";
import { LAT, LNG, closeBusiness, inQueue, openBusiness, sendForReview, type NewBusiness } from "./_new-business";

/**
 * Spec:     19-publish-approve-visible
 * Purpose:  The most critical path on the site, end to end: a business signs
 *           up, fills its page and sends it for review, the admin approves it,
 *           and it is on /producers, on the map and on its own page. Until
 *           each step is done, nobody outside sees it.
 * Touches:  the REAL backend of a PR or merge-queue run, no mocks. The
 *           business is deleted at the end.
 * Does NOT: walk the sign-up form (flows/18, 22), the reject and resubmit loop
 *           (flows/40) or each missing item of the review gate (flows/34,
 *           tests/ submission gate).
 * History:  MEH-216 (creation). Until 29/12/2026 it waited for SMOKE_ADMIN_*
 *           variables that no E2E job passes and was skipped in every run;
 *           meanwhile a draft stopped being approvable (MEH-2121), so it is
 *           now the owner who sends it.
 */

interface ListProducer {
  id: string;
  status: string;
  slug: string;
}

test.describe("Publish → approve → visible (MEH-216 critical path)", () => {
  test("a new business is hidden until it is sent and approved, then live on /producers, the map and its page", async ({
    request,
    page,
    browser,
    baseURL,
  }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the target, which the product cannot move: it opens a business, so it runs on the local backend of every PR run and never writes to staging
    test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project: one account and one phone, so one project opens the business
    test.skip(test.info().project.name !== "mobile" || test.info().repeatEachIndex > 0, "one business per run (codes and sends per hour); the nightly order walk runs the phone project");
    test.setTimeout(120_000);

    const tag = `E2E-MEH216-${Date.now()}`;
    const name = `בדיקת ${tag}`;
    const admin = await authedContext("admin");
    let business: NewBusiness | null = null;

    const publicList = async (query = "") => {
      const res = await request.get(`/api/producers?q=${encodeURIComponent(tag)}${query}`);
      expect(res.ok(), `public list (${res.status()})`).toBeTruthy();
      return ((await res.json()) as ListProducer[]).find((p) => p.id === business?.id);
    };

    try {
      business = await openBusiness(browser, admin, {
        origin: String(baseURL),
        account: "persona-buyer-20@example.com",
        phone: "0500000091",
        name,
      });

      // Complete, and still a draft: not in the queue, not public, and the
      // admin cannot publish what its owner has not sent.
      expect((await inQueue(admin, "draft", business.id))?.name).toBe(name);
      expect(await inQueue(admin, "pending", business.id), "a draft is not in the review queue").toBeUndefined();
      expect(await publicList(), "a draft is not public").toBeUndefined();
      expect((await admin.post(`/api/admin/producers/${business.id}/approve`)).status(), "a draft cannot be approved").toBe(409);

      // The owner sends it from the dashboard.
      const dashboard = await business.owner.newPage();
      await sendForReview(dashboard);

      expect(await inQueue(admin, "pending", business.id), "sent, so it is in the review queue").toBeTruthy();
      expect(await publicList(), "waiting for review is not public").toBeUndefined();

      const approved = await admin.post(`/api/admin/producers/${business.id}/approve`, { params: { slug: tag.toLowerCase() } });
      expect(approved.ok(), `approve (${approved.status()}): ${await approved.text()}`).toBeTruthy();

      const listed = await publicList();
      expect(listed, "approved, so it is on the public list").toBeTruthy();
      expect(listed?.status).toBe("approved");
      expect(await publicList(`&lat=${LAT}&lng=${LNG}&radius_km=25`), "and near its address on the map").toBeTruthy();

      await page.goto(`/producers?q=${encodeURIComponent(tag)}`);
      await expect(page.getByTestId("producer-card").filter({ visible: true })).toHaveCount(1, { timeout: 15_000 });
      await page.goto(`/${listed?.slug}`);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 15_000 });

      // The owner's dashboard knows it too, with the one link to her page.
      await dashboard.goto("/producer/dashboard");
      await expect(dashboard.getByTestId("producer-overview")).toHaveAttribute("data-state-approved", "true", { timeout: 20_000 });
      await expect(dashboard.getByTestId("dashboard-view-page")).toHaveAttribute("href", new RegExp(`/producer/${business.id}$`));
    } finally {
      await closeBusiness(admin, business);
      await admin.dispose();
    }
  });
});
