import { test, expect } from "./_cloudinary-stub";
import type { APIRequestContext, Page } from "@playwright/test";
import { authedContext, fixtureExists } from "../auth-fixture";
import { expectSeen } from "./_seen";

/**
 * Spec:     61-outreach-links
 * Purpose:  The two links every outreach message carries, end to end against
 *           the REAL backend: the preview link (/v/<code>, the business sees its
 *           page before it exists) and the claim link (/c/<code>, it takes the
 *           page). Both are minted by an admin for an ownerless draft and sent
 *           to a business outside the site, so a broken link is seen only by
 *           the business, and never reported back. Three cells per link:
 *             valid    → the page, and its main block is seen (expectSeen);
 *             unknown  → the invalid state, not an endless loader or a crash;
 *             dead     → the same link after the draft is deleted gets the
 *                        invalid state. The server answers one 404 for unknown,
 *                        expired, published, claimed and deleted
 *                        (services/share_links.py); an expired code is covered
 *                        in pytest (tests/test_meh3896_share_links.py), which
 *                        can move the clock. A browser run cannot.
 * Touches:  POST /admin/producers (as_draft), POST /admin/producers/{id}/
 *           preview-link and /claim-link, DELETE /admin/producers/{id};
 *           the pages /v/[token] and /c/[token].
 * Does NOT: claim the business (tests/test_producer_claim.py owns that, and a
 *           claim needs a second account), or send anything to anyone.
 * History:  MEH-4130 (creation, 01/12/2026). The card names /draft-preview/
 *           <token>; since MEH-3896 the links an admin mints are /v/<code> and
 *           /c/<code>, so those are what this spec opens.
 *
 * Runs once, on the desktop project: it creates a real draft, and the mint
 * routes are 30/hour per admin. The admin is the REQUIRED demo-admin fixture,
 * so the spec cannot skip itself on a missing account (MEH-3520).
 */

const TAG = `E2E-MEH4130-${Date.now()}`;
const UNKNOWN = "zzzzzzzzzzzz"; // 12 characters, the short-code length; never minted

function pathOf(url: string): string {
  return new URL(url).pathname;
}

// The pages render the invalid state on ANY failed read (a 429, a 500, a
// network error: DraftPreviewClient.jsx ends in .catch(() => setProducer(null))).
// So each "invalid" cell also requires the read itself to answer 404, the one
// status the server gives for unknown, expired, claimed and deleted codes.
async function openExpecting404(page: Page, path: string, apiPart: string): Promise<void> {
  const read = page.waitForResponse((r) => r.url().includes(apiPart), { timeout: 20_000 });
  await page.goto(path);
  expect((await read).status(), `${apiPart} for ${path}`).toBe(404);
}
const PREVIEW_API = "/producer-preview/";
const CLAIM_API = "/producer-claim/preview";

test.describe("outreach links: preview and claim (MEH-4130)", () => {
  test.describe.configure({ mode: "serial" });

  let admin: APIRequestContext;
  let producerId = "";
  let previewPath = "";
  let claimPath = "";

  test.beforeAll(async ({}, testInfo) => {
    // eslint-disable-next-line playwright/no-skipped-test -- one project only: the spec writes a real draft and the mint routes are 30/hour
    test.skip(testInfo.project.name !== "desktop", "single-project guard (real writes)");
    expect(fixtureExists("admin"), "global-setup provisioned no admin fixture").toBeTruthy();
    admin = await authedContext("admin");

    const created = await admin.post("/api/admin/producers", {
      data: {
        name: `${TAG} משק בדיקה`,
        as_draft: true,
        city: "תל אביב",
        description: "טיוטת בדיקה אוטומטית לקישורי הפנייה. נמחקת בסוף הריצה.",
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    producerId = (await created.json()).id;

    const preview = await admin.post(`/api/admin/producers/${producerId}/preview-link`);
    expect(preview.status(), await preview.text()).toBe(200);
    previewPath = pathOf((await preview.json()).url);
    expect(previewPath).toMatch(/^\/v\/[A-Za-z0-9_-]+$/);

    const claim = await admin.post(`/api/admin/producers/${producerId}/claim-link`);
    expect(claim.status(), await claim.text()).toBe(200);
    claimPath = pathOf((await claim.json()).url);
    expect(claimPath).toMatch(/^\/c\/[A-Za-z0-9_-]+$/);
  });

  test.afterAll(async () => {
    if (producerId) {
      await admin.delete(`/api/admin/producers/${producerId}`).catch(() => {
        /* fail-open: an orphan is tagged E2E-MEH4130-* and admin-sweepable */
      });
    }
    await admin?.dispose();
  });

  test("valid preview link: the business sees its page and its «אודות» block", async ({ page }) => {
    await page.goto(`/he${previewPath}`);
    await expect(page.getByTestId("draft-preview-banner")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(TAG);
    await expectSeen(page.locator("#section-bio"), "the draft's \"אודות\" block", 10_000);
  });

  test("valid claim link: the business sees its name and the sign-up action", async ({ page }) => {
    await page.goto(`/he${claimPath}`);
    await expect(page.getByTestId("owner-invite-ready")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("owner-invite-title")).toContainText(TAG);
    await expectSeen(page.getByTestId("owner-invite-send-code"), "the button that sends the code");
  });

  test("unknown preview and claim codes show the invalid state", async ({ page }) => {
    await openExpecting404(page, `/he/v/${UNKNOWN}`, PREVIEW_API);
    await expectSeen(page.getByTestId("draft-preview-invalid"), "preview: invalid state", 20_000);
    await openExpecting404(page, `/he/c/${UNKNOWN}`, CLAIM_API);
    await expectSeen(page.getByTestId("claim-invalid"), "claim: invalid state", 20_000);
  });

  test("a link whose draft was deleted shows the invalid state", async ({ page }) => {
    const del = await admin.delete(`/api/admin/producers/${producerId}`);
    expect(del.ok(), `DELETE failed (${del.status()})`).toBeTruthy();
    producerId = "";
    await openExpecting404(page, `/he${previewPath}`, PREVIEW_API);
    await expectSeen(page.getByTestId("draft-preview-invalid"), "dead preview link", 20_000);
    await openExpecting404(page, `/he${claimPath}`, CLAIM_API);
    await expectSeen(page.getByTestId("claim-invalid"), "dead claim link", 20_000);
  });
});
