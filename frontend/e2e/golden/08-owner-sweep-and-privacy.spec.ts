import { expect, test } from "@playwright/test";
import {
  FLAGGED,
  OWNER_FRAME,
  PAGES,
  buildHasFlagOn,
  settled,
  watchFailedReads,
} from "../flows/_owner-sweep";
import { goldenSession } from "./session";
import type { PersonaKey } from "./personas";

/**
 * Spec:     golden/08-owner-sweep-and-privacy
 * Purpose:  Once a week (golden-path.yml), as each seeded business type, open
 *           every owner-dashboard page and fail on a dead end; then check that
 *           one business cannot change another business's product, event or
 *           location, nor read the admin list (MEH-4503, Sapir 09/12: a sweep
 *           per business type and privacy between businesses, weekly).
 * Touches:  nothing. The cross-business calls are PUT with an empty body, so
 *           even if one were let through it would change no field.
 * Does NOT: replace flows/73 (the demo owner on every PR), or walk a tool in
 *           depth (golden/01–05 do that per persona).
 * Runs:     only in the `golden` project, against staging seeded with
 *           `seed_demo_business.py --golden` (MEH-2897).
 */

/** The five business personas: products, events, organizer, rescue, locations. */
const BUSINESSES: PersonaKey[] = ["g1", "g2", "g3", "g4", "g5"];

for (const key of BUSINESSES) {
  test.describe(`${key}: every dashboard page`, () => {
    for (const route of PAGES) {
      test(`${route}`, async ({ browser, baseURL, request }) => {
        const who = await goldenSession(key, baseURL!);
        const context = await who.newContext(browser);
        try {
          const page = await context.newPage();
          const failed = watchFailedReads(page, new URL(baseURL!).origin);
          await page.goto(route);
          if (FLAGGED[route] && !(await buildHasFlagOn(request, FLAGGED[route]))) {
            await expect(page.locator("main").first(), `${route} with the flag off`).toContainText("404", {
              timeout: 20_000,
            });
          } else {
            await settled(page);
            // A page that is not this type's (insights for an organizer) may
            // send her to another dashboard page; leaving the owner area may not.
            await expect
              .poll(() => new URL(page.url()).pathname.replace(/^\/(he|en)(?=\/|$)/, ""))
              .toMatch(/^\/producer\/dashboard(\/|$)/);
            await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
            await expect(page.locator("main").first()).not.toContainText(/משהו השתבש|שגיאה בטעינה/);
          }
          expect(failed, `${key}: failed reads on ${route}`).toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
  });
}

test.describe("privacy between businesses", () => {
  test("one business cannot edit another's product, event or location", async ({ baseURL }) => {
    const g1 = await goldenSession("g1", baseURL!);
    const g2 = await goldenSession("g2", baseURL!);
    const g5 = await goldenSession("g5", baseURL!);

    // Real ids, read by their owners. An empty list would make every refusal
    // below a refusal of nothing, so each must hold at least one row.
    const products = (await (await g1.api.get("/producers/me/products")).json()) as { id: string }[];
    const events = (await (await g2.api.get("/events/mine")).json()) as { id: string }[];
    const locations = (await (await g5.api.get("/producers/me/locations")).json()) as { id: string }[];
    expect(products.length, "g1 has a seeded product").toBeGreaterThan(0);
    expect(events.length, "g2 has a seeded event").toBeGreaterThan(0);
    expect(locations.length, "g5 has a seeded location").toBeGreaterThan(0);

    // 404 for a product or event (its existence is not confirmed to a
    // stranger, MEH-1001); 403 for a location (MEH-1421). Either is a refusal.
    const product = await g2.api.put(`/producers/me/products/${products[0].id}`, {});
    expect([403, 404], "g2 edits g1's product").toContain(product.status());
    const event = await g1.api.put(`/events/${events[0].id}`, {});
    expect([403, 404], "g1 edits g2's event").toContain(event.status());
    const location = await g1.api.put(`/producers/me/locations/${locations[0].id}`, {});
    expect([403, 404], "g1 edits g5's location").toContain(location.status());

    // Her own list never carries another business's row.
    const g2Products = (await (await g2.api.get("/producers/me/products")).json()) as { id: string }[];
    expect(g2Products.map((p) => p.id)).not.toContain(products[0].id);
  });

  test("a business owner cannot read the admin list of businesses", async ({ baseURL }) => {
    const g1 = await goldenSession("g1", baseURL!);
    const res = await g1.api.get("/admin/producers");
    expect(res.status(), "GET /admin/producers as an owner").toBe(403);
  });
});
