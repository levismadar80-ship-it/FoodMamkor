// @ts-check
/**
 * Module:   weekly-menu-share
 * Purpose:  «מה יש השבוע»: the ready WhatsApp message a business sends to her
 *           customers, a group or her status. It lists what can be ordered this
 *           week, the days that are open and the order link.
 * Touches:  nothing: pure text from the owner's menu preview.
 * Does NOT: read the menu (OrderWeekShareCard.jsx does, through the owner's
 *           preview route) or send anything. WhatsApp opens with the text and
 *           she picks the chat herself.
 * Related:  components/dashboard/orders/OrderWeekShareCard.jsx (the one caller),
 *           lib/product-orders.js `israelDay` / `dayLabel` (the day words)
 * History:  MEH-3931 (creation, 27/11/2026)
 */

import { dayLabel, israelDay } from "@/lib/product-orders";
import { israelToday } from "@/lib/israel-date";
import { agorotToShekels } from "@/lib/money";
import { formatPriceRange } from "@/lib/utils";
import { soldOn } from "@/lib/daily-stock";
import { productSlots } from "@/lib/product-weekdays";
import { isolate } from "@/lib/bidi";  // MEH-3978

const WEEK_DAYS = 7;

/**
 * The Israel days of the coming seven (today included) with an open slot,
 * each once, soonest first.
 * @param {{ slots?: { start: string }[] }} menu
 * @param {Date} [now]
 * @returns {string[]}
 */
export function weekDays(menu, now = new Date()) {
  const today = israelToday(now);
  // The seventh calendar date from today, not 7 × 24 hours (MEH-2290).
  const last = new Date(`${today}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() + WEEK_DAYS - 1);
  const end = israelToday(last);
  const days = (menu.slots ?? [])
    .map((s) => israelDay(s.start))
    .filter((d) => d !== null && d >= today && d <= end);
  return [...new Set(/** @type {string[]} */ (days))].sort();
}

/**
 * «32₪», «40₪–60₪», plus «לק״ג» / «ל-100 גרם» for a price that is not per unit.
 * With sizes or flavours (MEH-3617), the range of the ones she can still
 * order this week: each carries the price the order stores.
 * @param {{ price_min_agorot: number, price_max_agorot: number, price_unit: string }} product
 * @param {{ price_agorot: number }[]} variants
 * @param {(key: string) => string} tUnit the `price_unit` translator
 */
function priceText(product, variants, tUnit) {
  const sold = variants.map((v) => v.price_agorot);
  const low = sold.length ? Math.min(...sold) : product.price_min_agorot;
  const high = sold.length ? Math.max(...sold) : product.price_max_agorot;
  const range = formatPriceRange(agorotToShekels(low), agorotToShekels(high));
  if (!range) return "";
  return product.price_unit === "unit" ? range : `${range} ${tUnit(product.price_unit)}`;
}

/**
 * What the week offers: each product she can still sell, the days it can be
 * ordered for and the sizes left on them. The rules are the order route's, so
 * the message never sends a customer to a day the route refuses.
 * @param {any} menu
 * @param {Date} now
 */
function weekOffers(menu, now) {
  const offers = [];
  for (const product of menu.products ?? []) {
    if (!product.in_stock) continue;
    const sold = weekDays({ slots: productSlots(menu, product, now) }, now)
      .map((day) => ({ day, ...soldOn(menu, product, day) }))
      .filter((d) => d.open);
    if (sold.length === 0) continue;
    offers.push({ product, days: sold.map((d) => d.day), variants: [...new Set(sold.flatMap((d) => d.variants))] });
  }
  return offers;
}

/**
 * The products on the menu that cannot be ordered for any of the seven days,
 * for the ready post «מה יש השבוע». A menu with no open day at all says
 * nothing about a product (she may sell only at the counter), so it rules
 * out none.
 * @param {any} menu
 * @param {Date} [now]
 * @returns {string[]}
 */
export function notThisWeek(menu, now = new Date()) {
  if (weekDays(menu, now).length === 0) return [];
  const offered = new Set(weekOffers(menu, now).map((o) => o.product.id));
  return (menu.products ?? []).filter((/** @type {any} */ p) => !offered.has(p.id)).map((/** @type {any} */ p) => String(p.id));
}

/**
 * The message, or null when there is nothing to offer this week (no product
 * in stock, or no day any of them can be ordered for).
 * @param {{
 *   menu: any,
 *   name: string,
 *   url: string,
 *   locale: string,
 *   t: (key: string, values?: Record<string, string>) => string,
 *   tUnit: (key: string) => string,
 *   now?: Date,
 * }} args  t: dashboard.producer.orders.share
 * @returns {string | null}
 */
export function weekMenuText({ menu, name, url, locale, t, tUnit, now = new Date() }) {
  const offers = weekOffers(menu, now);
  if (offers.length === 0) return null;
  const days = [...new Set(offers.flatMap((o) => o.days))].sort();
  // Noon UTC is the same date on the Israel clock, winter and summer.
  const words = (/** @type {string[]} */ list) => list.map((d) => dayLabel(`${d}T12:00:00Z`, locale)).join(", ");
  const lines = offers.map(({ product, days: own, variants }) => {
    const price = priceText(product, variants, tUnit);
    const line = price ? `• ${isolate(product.name)} · ${price}` : `• ${isolate(product.name)}`;
    return own.length < days.length ? `${line} · ${t("message.only", { days: words(own) })}` : line;
  });
  const dayWords = words(days);
  return [
    t("message.title", { name: isolate(name) }),
    "",
    ...lines,
    "",
    t("message.days", { days: dayWords }),
    t("message.order", { url }),
  ].join("\n");
}
