import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { adminRole, authedContext, noAdminHere } from "../auth-fixture";
import { expectDraftStaysDraft } from "./_draft-gates";
import { ownVisitor } from "./_own-visitor";

/**
 * Spec:     19-publish-approve-visible
 * Purpose:  Guards the single most critical path on the site —
 *           a business registers, a shop goes live, a shop is hidden. A silent
 *           regression anywhere in the chain (status propagation, MEH-799
 *           image gate, admin queue, /producers + /map filters) breaks the
 *           core product unnoticed; this spec fails loudly when it does.
 * Touches:  REAL staging backend (no mocks) via the Next.js `/api` proxy —
 *           POST /auth/register/producer, POST /auth/login,
 *           GET/PUT/POST/DELETE /admin/producers/*, GET /producers.
 * Does NOT: re-test the 5-frame register *wizard UI* — that is owned by
 *           18-producer-register-wizard.spec.ts. This spec owns the
 *           cross-system propagation, not the form rendering.
 * History:  MEH-216 (creation).
 *
 * // MEH-360: RUNS on the Vercel preview deploy (in CI / by Sapir), NOT in the
 * CC sandbox — envoy denies the preview + *.up.railway.app there.
 *
 * Design notes (Phase 0, MEH-216):
 * - The producer row is born from the *real* public publish endpoint
 *   (POST /auth/register/producer → status="draft"; it wrote
 *   "pending_whatsapp" when this note was written, a status removed in
 *   MEH-2124). That endpoint
 *   gates the producer's own login behind email verification and returns no
 *   token (anti-enumeration RegisterAck), so the rest of the lifecycle can't
 *   be driven by clicks on staging. Everything after publish is therefore
 *   driven through the REAL admin API (seeded admin → JWT), which is exactly
 *   how the queue is operated in production. No request is stubbed — this is a
 *   real-backend flow, honouring the no-mocks rule (frontend/e2e/CLAUDE.md).
 * - From a draft to approval the owner confirms her e-mail, which no browser test
 *   can do (_draft-gates.ts), so the second test starts from a shop the admin
 *   publishes, the way most shops here begin.
 * - Cleanup: the disposable producer is deleted in `finally` regardless of
 *   outcome. The name carries a unique E2E-MEH216-<ts> tag so any orphan left
 *   by an aborted run is trivially identifiable in the admin queue.
 *
 * The admin: auth-fixture.ts adminRole(). Until 31/12/2026 this spec asked for
 *   SMOKE_ADMIN_*, which e2e.yml never sets, and was skipped in every run
 *   (MEH-4467). It now runs on each run's own backend, with its demo admin.
 */

const TAG = `E2E-MEH216-${Date.now()}`;
const PRODUCER_NAME = `בדיקת ${TAG}`; // Hebrew letters satisfy the >=3-letter validator (MEH-555)

// Tel Aviv: real coordinates, so the row clears the /map geo + radius filter.
const LAT = 32.0853;
const LNG = 34.7818;
// The create asks for a photo and never fetches it (MEH-799).
const TEST_IMAGE = "https://res.cloudinary.com/demo/image/upload/sample.jpg";

interface QueueProducer {
  id: string;
  name: string;
  slug: string | null;
  status: string;
}
interface ListProducer {
  id: string;
  name: string;
  status: string;
}
interface Category {
  id: number;
  name: string;
}



test.describe("Register → live → hidden (MEH-216 critical path)", () => {
  test.use({ extraHTTPHeaders: ownVisitor });

  test("a business that registers is a draft: not in the queue, not public, and can't be approved unsent", async ({
    request,
  }) => {
    test.skip(noAdminHere(), "the demo passwords are not set on this computer");
    // Run on ONE project only: this spec creates a real staging producer, and
    // the /auth/register limiter quota is shared across CI runs (frontend/e2e/
    // CLAUDE.md). Two projects → two registrations → wasted quota + DB litter.
    test.skip(
      test.info().project.name !== "desktop",
      "single-project guard — avoid a duplicate staging registration",
    );

    let producerId = "";
    // .test TLD is rejected (MEH-353); the password is >=12 and unique, so it clears HIBP and the deny-list.
    const owner = { email: `e2e-${Date.now()}@example.com`, password: `Meh216Qa!${Date.now()}` };
    // MEH-1858: an authenticated CONTEXT, not a bare token — _check_fingerprint
    // (auth.py:211-230) needs the __Secure-Fgp cookie that storageState carries.
    const adminCtx = await authedContext(adminRole());

    try {

      // ── 1) A real, existing category for the publish payload ────────────
      const catsRes = await request.get("/api/categories");
      expect(catsRes.ok(), `GET /categories failed (${catsRes.status()})`).toBeTruthy();
      const cats = (await catsRes.json()) as Category[];
      expect(cats.length, "no categories seeded on staging").toBeGreaterThan(0);
      const categoryId = cats[0].id;

      // ── 2) PUBLISH via the REAL public route ────────────────────────────
      const regRes = await request.post("/api/auth/register/producer", {
        data: {
          email: owner.email,
          name: "בודקת אוטומציה",
          password: owner.password,
          producer_name: PRODUCER_NAME,
          short_description: "בית עסק בדיקה אוטומטי",
          city: "תל אביב",
          address: "הרצל 1",
          lat: LAT,
          lng: LNG,
          phone: "0501234567",
          primary_contact_method: "phone",
          category_ids: [categoryId],
          producer_license_number: "000000000", // covers any license-gated category
          declaration_accepted: true, // handler 422s when falsy (MEH-759)
          terms_accepted: true, // schema 422s when omitted/false (MEH-2080: 18+ + terms)
        },
      });
      expect(
        regRes.ok(),
        `publish failed (${regRes.status()}): ${await regRes.text()}`,
      ).toBeTruthy();

      // ── 3) Lands as a DRAFT, NOT in the review queue ────────────────────
      // MEH-2100: registration no longer puts a business in front of the
      // admin. It lands in `draft` and only reaches the queue via
      // POST /producers/me/submit-for-review. Asserted in BOTH directions,
      // because "not in the pending queue" alone would also be satisfied by
      // the producer not existing at all.
      const draftRes = await adminCtx.get("/api/admin/producers?status=draft");
      expect(draftRes.ok(), `admin draft fetch failed (${draftRes.status()})`).toBeTruthy();
      const drafts = (await draftRes.json()) as QueueProducer[];
      const mine = drafts.find((p) => p.name === PRODUCER_NAME);
      expect(mine, "registered producer not found in the draft list").toBeTruthy();
      producerId = mine!.id;
      expect(mine!.status).toBe("draft");

      const queueRes = await adminCtx.get("/api/admin/producers?status=pending");
      expect(queueRes.ok(), `admin queue fetch failed (${queueRes.status()})`).toBeTruthy();
      const queue = (await queueRes.json()) as QueueProducer[];
      expect(
        queue.find((p) => p.id === producerId),
        "a draft must NOT appear in the admin review queue",
      ).toBeFalsy();

      // ── 3b) Not public yet — approval is what flips visibility ───────────
      const preList = (await (
        await request.get(`/api/producers?q=${encodeURIComponent(TAG)}`)
      ).json()) as ListProducer[];
      expect(
        preList.find((p) => p.id === producerId),
        "a pending producer must NOT be publicly visible",
      ).toBeFalsy();

      // ── 4) Nothing moves it forward before it is ready ───────────────────
      await expectDraftStaysDraft(adminCtx, request, producerId, owner);
    } finally {
      await removeBusiness(adminCtx, producerId);
    }
  });

  test("a shop the admin publishes is live on /producers and /map, and gone from both when hidden", async ({
    request,
    page,
  }) => {
    test.skip(noAdminHere(), "the demo passwords are not set on this computer");
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the page cannot move
    test.skip(test.info().project.name !== "desktop", "one project is enough: it writes a business");
    const tag = `${TAG}-live`;
    const name = `בדיקת ${tag}`;
    const adminCtx = await authedContext(adminRole());
    let producerId = "";
    const inList = async (query = "") => {
      const res = await request.get(`/api/producers?q=${encodeURIComponent(tag)}${query}`);
      expect(res.ok(), `public list (${res.status()})`).toBeTruthy();
      return ((await res.json()) as ListProducer[]).map((p) => p.id);
    };
    const onMap = () => inList(`&lat=${LAT}&lng=${LNG}&radius_km=25`);

    try {
      const made = await adminCtx.post("/api/admin/producers", {
        data: {
          name,
          city: "תל אביב",
          phone: "0501234567",
          allow_duplicate: true, // the phone is shared by every business of the tests (MEH-3883)
          short_description: "בית עסק בדיקה אוטומטי",
          description: "נוצר על ידי בדיקה אוטומטית ונמחק בסופה.",
          category_ids: [],
          images: [TEST_IMAGE],
          has_physical_location: true,
          by_arrangement: true,
          lat: LAT,
          lng: LNG,
        },
      });
      expect(made.ok(), `admin create (${made.status()}): ${await made.text()}`).toBeTruthy();
      producerId = ((await made.json()) as { id: string }).id;

      expect(await inList(), "live in the directory").toEqual([producerId]);
      expect(await onMap(), "live on the map").toEqual([producerId]);

      await page.goto(`/producers?q=${encodeURIComponent(tag)}`);
      const card = page.getByTestId("producer-card").filter({ visible: true });
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(name);

      const hidden = await adminCtx.post(`/api/admin/producers/${producerId}/toggle-status`);
      expect(hidden.ok(), `hide (${hidden.status()}): ${await hidden.text()}`).toBeTruthy();
      expect(await inList(), "hidden: out of the directory").toEqual([]);
      expect(await onMap(), "hidden: off the map").toEqual([]);
    } finally {
      await removeBusiness(adminCtx, producerId);
    }
  });
});

/** A business left by a run that broke off carries the E2E-MEH216 tag. */
async function removeBusiness(admin: APIRequestContext, id: string): Promise<void> {
  if (id) await admin.delete(`/api/admin/producers/${id}`).catch(() => undefined);
  await admin.dispose();
}
