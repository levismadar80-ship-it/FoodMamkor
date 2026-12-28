import { expect, type Page } from "@playwright/test";

/**
 * Module:   lists-shots
 * Purpose:  The frozen data of the /producers, /events and /cart frames of
 *           parity.spec.ts, and the check that it reached the page.
 * Touches:  page.route and localStorage of the page under test only.
 * Does NOT: take the shots (parity.spec.ts), or cover the unfiltered lists:
 *           those rows are drawn by the server, where page.route cannot reach.
 * Related:  fixtures/map-producers.json (the same businesses as the map frame).
 * History:  MEH-3080 (creation, 22/12): the header's search box and the filter
 *           bar changed shape on these pages and no frame held them.
 *
 * The card photos are a flat block: Next's own server fetches the real ones,
 * out of reach of image-cache.ts, so a slow or failed fetch would move the frame.
 *
 * Both lists open with a city: a filtered list is read by the browser, so its
 * rows and its count come from the stub and not from the live catalog.
 */
export const LIST_CITY = "ירושלים";

/** What the page asks for its rows; its other reads (/count, /categories) pass. */
const ROWS_RE = /\/api\/producers(?:\?[^#]*)?$/;
const EVENTS_RE = /\/api\/events(?:\?[^#]*)?$/;

const EVENTS = [
  { id: 9401, title: "יום פתוח במשק: טעימות גבינות וסיור ברפת", event_date: "2026-07-21", event_time: "10:00:00", category: "טעימות", city: LIST_CITY, producer_id: 9301, producer_name: "משק ברק", price: 0, image_url: null, description: null },
  { id: 9402, title: "שוק איכרים של ערב", event_date: "2026-07-23", event_time: "17:30:00", category: "שוק", city: LIST_CITY, producer_id: 9302, producer_name: "גינת הירק של נעמי", price: 0, image_url: null, description: null },
  { id: 9403, title: "סדנת לחם מחמצת", event_date: "2026-07-28", event_time: "09:00:00", category: "סדנה", city: LIST_CITY, producer_id: 9303, producer_name: "מאפיית אבן הריחיים", price: 180, image_url: null, description: null },
];

const CART_BUSINESS = "a1b2c3d4-0000-4000-8000-000000000001";
const BREAD = "a1b2c3d4-0000-4000-8000-0000000000b1";
const ROLLS = "a1b2c3d4-0000-4000-8000-0000000000b2";

const product = (id: string, name: string, agorot: number) => ({
  id, name, image_url: null, price_min_agorot: agorot, price_max_agorot: agorot, price_unit: "unit",
  price_is_estimate: false, in_stock: true, contains_alcohol: false, variants: [], option_groups: [],
});
// One open window: with none, the cart's main button is the business's own
// contact channel and not «cart-continue» (MEH-4467).
const SLOT = { start: "2026-07-20T07:00:00Z", end: "2026-07-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true, location_id: null, zone_name: null };
const MENU = {
  producer_id: CART_BUSINESS, business_id_number: "", cancel_cutoff_hours: 24, lead_time_hours: 24,
  min_order_agorot: null, slots: [SLOT], stock: [], products: [product(BREAD, "לחם מחמצת", 3200), product(ROLLS, "לחמניות שיפון", 1800)],
};

const json = (body: string, headers = {}) => ({ status: 200, contentType: "application/json", headers, body });

const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#8a9a7b"/></svg>';

/** Six businesses for a filtered /producers. */
export async function stubProducersList(page: Page, businesses: string): Promise<void> {
  await page.route(/\/_next\/image\?/, (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: PHOTO }));
  const total = String((JSON.parse(businesses) as unknown[]).length);
  await page.route(ROWS_RE, (route) => route.fulfill(json(businesses, { "x-total-count": total })));
}

/** Three events for a filtered /events. */
export async function stubEventsList(page: Page): Promise<void> {
  await page.route(EVENTS_RE, (route) => route.fulfill(json(JSON.stringify(EVENTS))));
}

/** The business as GET /producers/{id} answers it: the cart refuses any other
 * shape and draws «בית עסק» with no link and no button (review of MEH-3080). */
function cartBusiness(fixture: string): string {
  const row = JSON.parse(fixture) as { categories: object[] };
  const categories = row.categories.map((c) => ({ ...c, requires_license: false }));
  return JSON.stringify({ ...row, categories, verified_at: "2026-01-15", images: [] });
}

/** One business's cart with two products, saved in this browser. */
export async function stubCart(page: Page, business: string, savedAt: Date): Promise<void> {
  await page.route(new RegExp(`/api/producers/${CART_BUSINESS}(?:\\?[^#]*)?$`), (route) => route.fulfill(json(cartBusiness(business))));
  await page.route(new RegExp(`/api/producers/${CART_BUSINESS}/order-menu(?:\\?[^#]*)?$`), (route) => route.fulfill(json(JSON.stringify(MENU))));
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [`meh_cart_${CART_BUSINESS}`, JSON.stringify({ picks: { [BREAD]: 2, [ROLLS]: 1 }, at: savedAt.getTime() })],
  );
}

/** The stub's own words are on the page: a refused payload draws a stable empty
 * list, and a frame of it would stay green for ever. */
export async function expectStubbed(page: Page, words: string[]): Promise<void> {
  for (const text of words) await expect(page.locator("main").getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
}
