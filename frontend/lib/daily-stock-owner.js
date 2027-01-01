// @ts-check
/**
 * Module:   daily-stock-owner
 * Purpose:  The owner's side of daily stock: read the week's prep list
 *           («מה להכין») and name its days.
 * Touches:  GET /producers/me/orders/prep · PUT …/prep/done («הוכן»).
 * Does NOT: set a limit — lib/orderable-products.js saves the product row
 *           (saveProductOrdering). Does NOT count: the server does.
 * Related:  components/dashboard/orders/OrderPrepList.jsx,
 *           backend/app/services/product_daily_stock.py::prep_list
 * History:  Daily stock (Fischgrund bakery, 27/11/2026; creation)
 */

import api from "@/lib/api";
import { GetMyPrepListProducersMeOrdersPrepGetResponse } from "@/lib/generated/api.zod";
import { dayLabel } from "@/lib/product-orders";
import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";
import { israelTime } from "@/lib/rescue";

/** @returns {Promise<any[]>} the days that have an order, soonest first */
export async function loadPrepList() {
  const { data } = await api.get("/producers/me/orders/prep");
  return GetMyPrepListProducersMeOrdersPrepGetResponse.parse(data).days;
}

/** How many a row asks for: an order line, a group buy's units or a bag's reserved. */
export const prepTotal = (/** @type {any} */ item) => item.units ?? item.reserved ?? item.confirmed + item.waiting;

/** Every row that can be marked «הוכן»; none from a server without the mark. @param {any} day @returns {any[]} */
export const markable = (day) => [...(day.lines ?? []), ...(day.group_buys ?? []), ...(day.bags ?? [])].filter((item) => item.key);

/** Ready: the mark holds all of it. An order that came after it opens the row again. */
export const isPrepDone = (/** @type {any} */ item) => Boolean(item.key) && item.done > 0 && item.done >= prepTotal(item);

/** «הוכן» on one row: saves how many the screen shows, or 0 to take it off. @param {string} day @param {string} key @param {number} qty */
export const savePrepDone = (day, key, qty) => api.put("/producers/me/orders/prep/done", { day, key, qty });

/** The days with one row's mark changed. @param {any[]} days @param {string} day @param {string} key @param {number} done @returns {any[]} */
export function withPrepDone(days, day, key, done) {
  const set = (/** @type {any[] | undefined} */ list) => list?.map((item) => (item.key === key ? { ...item, done } : item));
  return days.map((d) => (d.day === day ? { ...d, lines: set(d.lines), group_buys: set(d.group_buys), bags: set(d.bags) } : d));
}

/**
 * «היום» / «מחר» / «יום שישי 4.12».
 * @param {string} day "YYYY-MM-DD" on the Israel clock
 * @param {string} locale
 * @param {(key: string) => string} t the orders translator (dashboard.producer.orders)
 * @param {Date} [now]
 */
export function prepDayName(day, locale, t, now = new Date()) {
  const today = israelToday(now);
  if (day === today) return t("tabs.today");
  // The next calendar date, not +24 hours (the night the clock goes back is 25).
  if (day === addDays(today, 1)) return t("prep.tomorrow");
  // Noon UTC is the same date on the Israel clock, winter and summer.
  return dayLabel(`${day}T12:00:00Z`, locale);
}

/**
 * MEH-4572: a prep line's add-ons as the kitchen reads them, «מלא ×2, ביצה
 * ×4»: every unit ordered (`all`), or only the confirmed ones (the packing
 * sheet). Options with none in that count are left out.
 * @param {{ add_ons?: { name: string, confirmed: number, waiting: number }[] }} line
 * @param {"all" | "confirmed"} which
 */
export function addOnsText(line, which) {
  return (line.add_ons ?? [])
    .map((a) => ({ name: a.name, n: which === "all" ? a.confirmed + a.waiting : a.confirmed }))
    .filter((a) => a.n > 0)
    .map((a) => `${a.name}\u00a0×${a.n}`)
    .join(", ");
}

/**
 * A day's lines, with one more after the sizes of a product that has a limit
 * for all its sizes together: their sum against that limit.
 * @param {any[]} lines the server's lines (sizes of one product are adjacent)
 * @returns {any[]}
 */
export function prepRows(lines) {
  /** @type {any[]} */
  const out = [];
  lines.forEach((line, i) => {
    out.push(line);
    const next = lines[i + 1];
    const last = !next || next.product_id !== line.product_id;
    if (!last || !line.variant_id || typeof line.product_limit !== "number") return;
    const sizes = lines.filter((l) => l.product_id === line.product_id && Boolean(l.variant_id));
    out.push({
      product_id: line.product_id,
      variant_id: "all",
      name: line.name,
      variant_name: null,
      all: true,
      confirmed: sizes.reduce((n, l) => n + l.confirmed, 0),
      waiting: sizes.reduce((n, l) => n + l.waiting, 0),
      limit: line.product_limit,
    });
  });
  return out;
}

/** Units to compare one line with another: 100 g steps as kilos. */
const unitsToMake = (/** @type {any} */ line) => (line.confirmed + line.waiting) / (line.price_unit === "100g" ? 10 : 1);

/**
 * A day's work in the order it is needed (Sapir 01/01/2027): products, group
 * buys and surprise bags together, by the hour of the first pickup or delivery
 * that is not over, the bigger quantity first within an hour, and what is over
 * last. A product is one item with all its sizes, so its sum row stays beside them.
 * @param {{ lines?: any[], group_buys?: any[], bags?: any[] }} day
 * @returns {{ at: string | null, items: { kind: "product" | "group_buy" | "bags", rows: any[] }[] }[]}
 *   one block per hour; `at` is "HH:MM", or null for what is over (or has no hour)
 */
export function prepByHour(day) {
  /** @type {Map<string, any[]>} */
  const products = new Map();
  for (const line of day.lines ?? []) {
    const key = line.product_id ?? `name:${line.name}`;
    products.set(key, [...(products.get(key) ?? []), line]);
  }
  const first = (/** @type {any[]} */ rows) => rows.map((row) => row.next_at).filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  const items = [
    ...[...products.values()].map((lines) => ({ kind: /** @type {const} */ ("product"), at: first(lines), size: lines.reduce((n, line) => n + unitsToMake(line), 0), rows: prepRows(lines) })),
    ...(day.group_buys ?? []).map((gb) => ({ kind: /** @type {const} */ ("group_buy"), at: first([gb]), size: gb.units, rows: [gb] })),
    ...(day.bags ?? []).map((bag) => ({ kind: /** @type {const} */ ("bags"), at: first([bag]), size: bag.reserved, rows: [bag] })),
  ];
  // A stable sort: the same hour and quantity keep the server's order, by name.
  items.sort((a, b) => (a.at ? Date.parse(a.at) : Infinity) - (b.at ? Date.parse(b.at) : Infinity) || b.size - a.size);
  /** @type {ReturnType<typeof prepByHour>} */
  const blocks = [];
  for (const { kind, at, rows } of items) {
    const hour = at ? israelTime(at) : null;
    if (blocks.at(-1)?.at !== hour || blocks.length === 0) blocks.push({ at: hour, items: [] });
    blocks[blocks.length - 1].items.push({ kind, rows });
  }
  return blocks;
}
