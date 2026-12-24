/**
 * Module:   _sample-data
 * Purpose:  The ordinary, fictional numbers, names and dates the demo business
 *           shows in the pictures of site-pictures.mjs. Each entry changes one
 *           API answer on its way to OUR browser: the real answer is fetched
 *           from staging, so its shape is the product's own, and only the
 *           values below are replaced. The same moment and the same numbers
 *           every run mean a picture changes only when the screen changes.
 * Does NOT: write anything to staging, or hold a real person's details. The
 *           staging board can hold another session's test order with a real
 *           phone number, so orders and customers are always replaced whole.
 * Related:  site-pictures.mjs (the pictures), _frame-guards.mjs.
 * History:  MEH-4407 (creation, 24/12/2026, Sapir: «מאשרת תתקן את הכל»).
 */

import { TEST_MARKS } from "./_frame-guards.mjs";

/** Thursday morning. Every picture is taken at this moment. */
export const NOW = "2026-12-24T09:00:00+02:00";

const SUNDAY = "2026-12-27";
const MONDAY = "2026-12-28";
const PHONE = "972501234567";
const POINTS = [
  { id: "00000000-0000-4000-8000-000000000001", label: "המאפייה", city: "זכרון יעקב" },
  { id: "00000000-0000-4000-8000-000000000002", label: "שוק האיכרים", city: "זכרון יעקב" },
];

const at = (day, hour) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+02:00`).toISOString();

function line(name, qty, unit, id) {
  return {
    product_id: `00000000-0000-4000-8000-0000000001${id}`, variant_id: null, name, variant_name: null, options: [], note: null, qty,
    unit_price_agorot: unit, price_unit: "unit", price_is_estimate: false, contains_alcohol: false, image_url: null,
  };
}

function order(id, customer, day, hour, items, note = null) {
  const total = items.reduce((sum, i) => sum + i.qty * i.unit_price_agorot, 0);
  return {
    id: `00000000-0000-4000-8000-0000000002${id}`, status: "pending", fulfilment: "pickup", slot_start: at(day, hour), slot_end: at(day, hour + 1),
    time_coordinated: false, handover_start: null, handover_end: null, items, estimated_total_agorot: total, final_total_agorot: null,
    delivery_fee_agorot: 0, delivery_city: null, place_label: null, customer_name: customer, note, proposal: null,
    created_at: "2026-12-24T06:30:00Z", expires_at: "2026-12-27T19:00:00Z", repeat: null, is_custom: false, guests: null,
    inspiration_image_url: null, customer_phone: PHONE, delivery_address: null, age_declared: false, has_estimate: false, owner_note: null,
    paid_at: null, arrival_confirmed_at: null, arrival_asked_at: null, arrival_cant_at: null, owed: false, source: "site", via_app: null,
    customer_orders: 1, customer_no_shows: 0, payments: [], paid_agorot: 0, margin: null, can_mark_sold_out: false,
  };
}

const ORDERS = [
  order("01", "דנה לוי", SUNDAY, 8, [line("חלה קלועה לשבת", 2, 2800, "01"), line("לחם כוסמין מלא", 1, 3600, "02")], "בלי שומשום בבקשה"),
  order("02", "יואב כהן", MONDAY, 10, [line("לחם מחמצת כפרי", 1, 3400, "03")]),
];
const boardOrders = (producerId) => ORDERS.map((o) => ({ ...o, producer_id: producerId }));

const window_ = (weekday, fulfilment, from, to) => ({
  weekday, start_time: `${from}:00`, end_time: `${to}:00`, fulfilment, location_id: null, zone_name: null,
});

/** The menu a customer meets: one pickup point, so the form opens on the times. */
export function customerMenu(body) {
  const full = menu(body);
  return { ...full, slots: full.slots.filter((s) => s.location_id === POINTS[0].id), pickup_points: full.pickup_points.slice(0, 1) };
}

function menu(body) {
  const slots = POINTS.flatMap(({ id }) => [SUNDAY, MONDAY].flatMap((day) =>
    [8, 9, 10, 11].map((h) => ({ start: at(day, h), end: at(day, h + 1), fulfilment: "pickup", alcohol_ok: true, location_id: id, zone_name: null }))));
  return {
    ...body, min_order_agorot: null, slots, full_slots: [], stock: [], shipping: null, business_id_number: "512345678",
    pickup_points: POINTS.map((p) => ({ ...p, address: null })), pickup_needs_place: false,
  };
}

const PREP_DAY = {
  day: "2026-12-25", group_buys: [], bags: [],
  lines: [["חלה קלועה לשבת", 8, 0], ["לחם מחמצת כפרי", 4, 1], ["עוגיות שקדים ללא גלוטן", 6, 0]].map(([name, confirmed, waiting], i) => ({
    product_id: `00000000-0000-4000-8000-00000000030${i}`, variant_id: null, name, variant_name: null, confirmed, waiting,
    price_unit: "unit", limit: null, product_limit: null, add_ons: [],
  })),
};

const both = (last_7d, last_30d, total) => ({ last_7d, last_30d, total });

/**
 * The answers that are changed, by the end of their path. A path that is not
 * here reaches the page as staging sent it.
 * @type {Array<[RegExp, (body: any) => any]>}
 */
export const PATCHES = [
  // The map and the lists: staging also holds the rows of our automatic tests.
  [/\/producers$/, (b) => (Array.isArray(b) ? b.filter((row) => !TEST_MARKS.some((re) => re.test(JSON.stringify(row)))) : b)],
  [/\/producers\/me\/order-settings$/, (b) => ({
    ...b, enabled: true, auto_confirm: false, custom_requests: false, shipping_enabled: false, business_id_number: "512345678", lead_time_hours: 24, time_mode: "slots",
  })],
  [/\/producers\/me\/order-windows$/, (b) => ({
    ...b, delivery_priced: true, delivery_zones: [], pickup_points: POINTS,
    windows: [window_(0, "pickup", "08:00", "13:00"), window_(0, "delivery", "16:00", "19:00"), window_(4, "pickup", "08:00", "18:00"), window_(5, "pickup", "07:00", "13:00")],
  })],
  [/\/producers\/me\/products\/ordering$/, (b) => ({ ...b, products: b.products.map((p) => ({ ...p, is_orderable: true, in_stock: true, ships: false })) })],
  [/\/producers\/me\/product-orders$/, () => ({ orders: boardOrders("00000000-0000-4000-8000-0000000000aa"), total: ORDERS.length })],
  [/\/producers\/me\/product-orders\/board$/, () => ({ orders: boardOrders("00000000-0000-4000-8000-0000000000aa"), total: ORDERS.length })],
  [/\/producers\/me\/product-orders\/customers$/, () => ({ customers: [] })],
  [/\/producers\/me\/orders\/prep$/, () => ({ days: [PREP_DAY] })],
  [/\/producers\/me\/order-menu\/preview$/, menu],
  [/\/events\/mine$/, (b) => b.slice(0, 1).map((e) => ({ ...e, title: "סדנת מחמצת לתחילת הדרך", event_date: "2027-01-07", city: "זכרון יעקב", is_active: true, registered_count: 4 }))],
  [/\/producers\/me\/analytics$/, (b) => ({
    ...b,
    profile_views: both(148, 595, 2140), search_appearances: both(41, 164, 610), whatsapp_clicks: both(9, 32, 118), contact_clicks: both(6, 21, 74),
    previous_windows: {
      profile_views: { last_7d: 131, last_30d: 520 }, search_appearances: { last_7d: 36, last_30d: 141 },
      whatsapp_clicks: { last_7d: 8, last_30d: 27 }, contact_clicks: { last_7d: 5, last_30d: 18 },
    },
  })],
];

/**
 * The fixed date and the sample numbers, for every page this context opens.
 * `moving` starts the clock at that moment instead of stopping it: a video
 * needs it, because Leaflet fades its map tiles in by Date and on a stopped
 * clock they stay invisible (measured 24/12/2026, an empty map in clip-found).
 */
export async function useSampleData(context, { moving = false } = {}) {
  if (moving) await context.clock.install({ time: new Date(NOW) });
  else await context.clock.setFixedTime(new Date(NOW));
  for (const [pattern, change] of PATCHES) {
    await context.route((url) => pattern.test(url.pathname), async (route) => {
      if (route.request().method() !== "GET") return route.abort();
      const response = await route.fetch();
      // A page and its API route can share a path (/producers): only data is changed.
      const isJson = (response.headers()["content-type"] ?? "").includes("application/json");
      if (!response.ok() || !isJson) return route.fulfill({ response });
      return route.fulfill({ response, json: change(await response.json()) });
    });
  }
}
