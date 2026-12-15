import { expect, test } from "@playwright/test";
import {
  FLAGGED,
  OWNER_FRAME,
  PAGES,
  buildHasFlagOn,
  expectedLanding,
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
 * Touches:  one owner PUT with an empty body on her own seeded product (the
 *           control that the route answers 200 to its owner). The
 *           cross-business calls are PUT with an empty body too: if one were
 *           let through it would set no field (the server may still
 *           normalise the row, as on any save).
 * Does NOT: replace flows/73 (the demo owner on every PR), or walk a tool in
 *           depth (golden/01–05 do that per persona).
 * Runs:     only in the `golden` project, against staging seeded with
 *           `seed_demo_business.py --golden` (MEH-2897).
 */

/** The five business personas: products, events, organizer, rescue, locations. */
const BUSINESSES: PersonaKey[] = ["g1", "g2", "g3", "g4", "g5"];

/**
 * Pages a type is sent away from on purpose, and where she lands. Every other
 * page must stay on its own path, as in flows/73; a new redirect is a red
 * until it is listed here with its reason.
 */
// The QR card opens only for a complete page (its share gate, qr-card/page.js);
// the seeded golden pages are 4 of 7 complete (measured 15/12: no WhatsApp
// verification, no visiting hours), so every one is sent home.
const QR_GATE = { "/producer/dashboard/qr-card": "/producer/dashboard" };
const EXPECTED_REDIRECT: Partial<Record<PersonaKey, Record<string, string>>> = {
  g1: QR_GATE,
  g2: QR_GATE,
  g3: {
    ...QR_GATE,
    // An organizer has no offer card (ADR-036): offer/page.js sends her to tools.
    "/producer/dashboard/offer": "/producer/dashboard/tools",
  },
  g4: QR_GATE,
  g5: QR_GATE,
};

const barePath = (url: string): string => new URL(url).pathname.replace(/^\/(he|en)(?=\/|$)/, "") || "/";

test("the page list is read from the registry, not empty", () => {
  // Control: an empty list would leave five sweeps of zero pages, all green.
  expect(PAGES).toContain("/producer/dashboard");
  expect(PAGES).toContain("/producer/dashboard/insights");
  expect(PAGES.length).toBeGreaterThan(10);
});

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
            // The preview's landing depends on her kind and status (an organizer
            // to the dashboard, an approved business to her public page), so it
            // is read, not listed here.
            const landing = await expectedLanding(page, route);
            const lands = EXPECTED_REDIRECT[key]?.[route] ?? landing.path;
            await expect.poll(() => barePath(page.url())).toBe(lands);
            if (landing.inFrame) await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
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

    // A product or an event answers a stranger 404, as for an id that does not
    // exist (MEH-1001: its existence is not confirmed). So each 404 below has
    // a control that the same id and route answer someone else: the owner's
    // own PUT for the product, the public read for the event. A renamed PUT
    // route is caught by scripts/check_api_contract.py (Deploy gate), which
    // checks every api.<verb>("/path") here against the backend routes.
    const own = await g1.api.put(`/producers/me/products/${products[0].id}`, {});
    expect(own.status(), "control: g1 saves her own product").toBe(200);
    const product = await g2.api.put(`/producers/me/products/${products[0].id}`, {});
    expect(product.status(), "g2 edits g1's product").toBe(404);

    const open = await g1.api.get(`/events/${events[0].id}`);
    expect(open.status(), "control: g2's event is public").toBe(200);
    const event = await g1.api.put(`/events/${events[0].id}`, {});
    expect(event.status(), "g1 edits g2's event").toBe(404);

    // A location says 403 to a stranger and 404 for a missing id (MEH-1421),
    // so 403 alone proves the id was found and refused.
    const location = await g1.api.put(`/producers/me/locations/${locations[0].id}`, {});
    expect(location.status(), "g1 edits g5's location").toBe(403);
  });

  test("a business owner cannot read the admin list of businesses", async ({ baseURL }) => {
    const g1 = await goldenSession("g1", baseURL!);
    const res = await g1.api.get("/admin/producers");
    expect(res.status(), "GET /admin/producers as an owner").toBe(403);
  });
});
