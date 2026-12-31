// @ts-check
/**
 * Module:   info-rows
 * Purpose:  The one gate for the business page's practical facts: which rows
 *           (delivery, pickup, other stores, hours, getting there) a business
 *           has, in page order, and the one line each closed row says.
 * Touches:  nothing (pure; the caller passes the clock and the translator)
 * Does NOT: draw the rows (components/BusinessInfo.jsx) or the tab
 *           (lib/section-nav.js); both read this, so a tab without a section
 *           cannot happen.
 * Related:  lib/quick-answers.js hasDeliverySection, lib/hours.js
 * History:  MEH-4467 (creation: the shorter business page, Sapir 23/12)
 */
import { isOnVacation, isOpeningSoon } from "@/lib/availability";
import { extraHoursOf } from "@/lib/extra-hours";
import { parseHours, readsWholeWeek, resolveStoreHours } from "@/lib/hours";
import { listFormat } from "@/lib/intl-cache";
import { israelToday } from "@/lib/israel-date";
import {
  ORDER_DAY_KEYS,
  getOrderWindowRanges,
  getUpcomingSpecialDates,
  israelNowParts,
  normalizeDayEntries,
} from "@/lib/order-window-status";
import { coordsNavLinks } from "@/lib/nav-links";
import { pickupPointsOf, primaryPoint } from "@/lib/producer-points";
import { hasDeliverySection, hasPartnerStores } from "@/lib/quick-answers";
import { humanTime } from "@/lib/time-format";

/** @typedef {"delivery" | "pickup" | "stores" | "hours" | "location"} InfoRowKey */
/** @typedef {(key: string, values?: Record<string, any>) => string} Translate */
/** @typedef {(city: string) => string} CityLabel */

/** The anchor of the whole group: the info tab's target. */
export const INFO_SECTION_ID = "section-info";
const DELIVERY_ID = "section-delivery";
/** @type {Record<string, string>} */
const OWN_ID = { hours: "section-business-hours", location: "section-location" };

/**
 * Does this business have a place on the map? `pin` is primaryPoint(producer),
 * computed once by the caller so the gate and the map read one value.
 * @param {any} producer @param {any} pin
 */
export function parseHasLocation(producer, pin) {
  return producer.has_physical_location !== false && pin !== null;
}

/** @param {any} producer */
const delivers = (producer) =>
  hasDeliverySection(producer) &&
  Boolean(producer.offers_delivery || producer.delivery_areas?.length > 0 || producer.delivery_nationwide);

/** @param {any} producer @param {string} today */
const hasAnyHours = (producer, today) =>
  getOrderWindowRanges(producer.order_window).length > 0 ||
  getUpcomingSpecialDates(producer.special_hours ?? null, new Date(`${today}T12:00:00Z`)).length > 0 ||
  Boolean(resolveStoreHours(producer)) ||
  extraHoursOf(producer).length > 0;

/**
 * The rows this business has, in page order, each with its anchor. The old
 * `#section-delivery` anchor goes to the first of delivery / pickup / stores,
 * because links from before the split point there for all three.
 * @param {any} producer
 * @param {string} today Israel day, YYYY-MM-DD: which rows there are changes
 *   with the day only, so a caller need not redraw every minute
 * @returns {{ key: InfoRowKey, id: string }[]}
 */
export function infoRowsOf(producer, today) {
  /** @type {InfoRowKey[]} */
  const keys = [];
  if (delivers(producer)) keys.push("delivery");
  if (hasDeliverySection(producer) && (producer.pickup_points || pickupPointsOf(producer).length > 0)) keys.push("pickup");
  if (hasPartnerStores(producer)) keys.push("stores");
  if (hasAnyHours(producer, today)) keys.push("hours");
  if (parseHasLocation(producer, primaryPoint(producer))) keys.push("location");
  let deliveryIdTaken = false;
  return keys.map((key) => {
    if (OWN_ID[key]) return { key, id: OWN_ID[key] };
    if (deliveryIdTaken) return { key, id: `section-${key}` };
    deliveryIdTaken = true;
    return { key, id: DELIVERY_ID };
  });
}

/**
 * A row's own title. `single`: the only row, so its title is the section's.
 * Among others the place is «מיקום»: the section's title above it already says
 * «הגעה» (MEH-4467, said twice on the live page 30/12/2026).
 * @param {InfoRowKey} key @param {Translate} t root translator @param {boolean} [single]
 */
export function infoRowTitle(key, t, single = true) {
  if (key === "delivery") return t("producer.detail.tabs.delivery");
  if (key === "pickup") return t("group_buys.delivery.pickup");
  if (key === "stores") return t("partner_stores.page_heading");
  if (key === "hours") return t("producer.detail.hours.heading");
  return t(single ? "producer.detail.sections.location" : "map.mini.default_label");
}

/**
 * The words the group's heading and tab are made of: only what this business
 * has. Pickup is left out when delivery and another fact are named; the other
 * stores are named only when they are the only row (their own title then).
 * @param {InfoRowKey[]} keys
 */
const namedKeys = (keys) => {
  const named = keys.filter((k) => k !== "stores");
  // Two words or more without it: pickup gives its place up to the others.
  return named.includes("delivery") && named.length > 2 ? named.filter((k) => k !== "pickup") : named;
};

const TAB_WORDS = 2;
/** @type {Record<string, string>} */
const WORD_KEYS = {
  delivery: "producer.detail.tabs.delivery",
  pickup: "group_buys.detail.pickup_label",
  hours: "producer.detail.hours.heading",
  location: "producer.detail.info.directions",
};

/**
 * «משלוח, שעות והגעה» (heading) or its two first words (tab). One row says
 * its own title.
 * @param {InfoRowKey[]} keys
 * @param {Translate} t root translator
 * @param {{ locale: string, short?: boolean }} options
 */
export function infoGroupLabel(keys, t, { locale, short = false }) {
  if (keys.length === 1) return infoRowTitle(keys[0], t);
  const named = namedKeys(keys);
  if (named.length === 1) return infoRowTitle(named[0], t);
  const words = (short ? named.slice(0, TAB_WORDS) : named).map((k) => t(WORD_KEYS[k]));
  // The words are titles elsewhere; inside one phrase only the first keeps its
  // capital («Delivery, hours, and directions»). Hebrew has none.
  return listFormat(locale, { type: "conjunction" }).format(words.map((w, i) => (i === 0 ? w : w.toLowerCase())));
}

/** The towns a business delivers to, each once. @param {any} producer @returns {string[]} */
const townsOf = (producer) => [...new Set((producer.delivery_areas || []).map((/** @type {any} */ a) => a?.city).filter(Boolean))];

/** @param {any} producer @param {Translate} t @param {CityLabel} cityLabel */
function deliverySummary(producer, t, cityLabel) {
  if (producer.delivery_nationwide) {
    const out = (producer.delivery_excluded_cities || []).filter(Boolean).length;
    return out > 0
      ? t("producer.detail.info.nationwide_except", { count: out })
      : t("producer.detail.info.nationwide");
  }
  const towns = townsOf(producer);
  if (towns.length === 0) return t("group_buys.delivery.arranged_group");
  return towns.length === 1 ? cityLabel(String(towns[0])) : t("producer.detail.info.towns", { count: towns.length });
}

/** @param {any} producer @param {Translate} t @param {CityLabel} cityLabel */
function pickupSummary(producer, t, cityLabel) {
  const points = pickupPointsOf(producer);
  const free = t("group_buys.delivery.free");
  if (points.length === 0) return free;
  const cities = [...new Set(points.map((/** @type {any} */ p) => p.city).filter(Boolean))];
  const oneCity = cities.length === 1 && points.every((/** @type {any} */ p) => p.city);
  if (points.length === 1) return oneCity ? `${free} · ${cityLabel(cities[0])}` : free;
  const where = oneCity
    ? t("producer.detail.info.points_in", { count: points.length, city: cityLabel(cities[0]) })
    : t("producer.detail.info.points", { count: points.length });
  return `${free} · ${where}`;
}

// What a pickup point can say besides its town.
const POINT_FACTS = ["label", "opening_hours", "phone", "order_cutoff_day", "pickup_note", "pickup_group_url"];

/**
 * Whether the pickup row has details to open. One point that is only a town is
 * all in the row's line («חינם · הוד השרון»); a list under it said the town a
 * second time (Sapir 31/12).
 * @param {any} producer
 * @returns {boolean}
 */
export function pickupHasDetails(producer) {
  const points = pickupPointsOf(producer);
  if (points.length !== 1) return points.length > 1;
  const [point] = points;
  const navigable = (point.precision ?? "exact") === "exact" && coordsNavLinks(point.lat, point.lng) !== null;
  return !point.city || navigable || (point.pickup_days ?? []).some(Boolean) || POINT_FACTS.some((fact) => String(point[fact] ?? "").trim() !== "");
}

// Drawn through HoursText, which isolates each range left-to-right.
/** @param {{ open: string, close: string }[]} ranges */
const todaysRangesText = (ranges) =>
  ranges.map((r) => `${humanTime(r.open)}–${humanTime(r.close)}`).join(", ");

/** @param {any} producer */
const visitsByArrangement = (producer) => Boolean(producer.by_arrangement) && producer.has_physical_location !== false;

/**
 * Today's visiting hours, out of the store's own hours text.
 * @param {any} producer @param {{ storeText: string, today: number, special: boolean }} now @param {Translate} t
 */
function visitToday(producer, { storeText, today, special }, t) {
  if (visitsByArrangement(producer)) return t("group_buys.delivery.arranged_group");
  const parsed = /** @type {Record<number, any> | null} */ (parseHours(storeText));
  if (!parsed || special) return null;
  // A day whose ranges cannot be read (an overnight one) is not «closed».
  if (parsed[today]?.length > 0 && normalizeDayEntries(parsed[today]).length !== parsed[today].length) return null;
  const ranges = normalizeDayEntries(parsed[today]);
  if (ranges.length > 0) return t("producer.detail.info.visit_today", { hours: todaysRangesText(ranges) });
  return readsWholeWeek(storeText) ? t("producer.detail.info.visit_closed_today") : null;
}

/**
 * Today's hours, never an open / closed verdict (the header owns that). null
 * when the answer is not certain: a vacation, a business that has not opened
 * yet, a text not read in full, or a special
 * date today beside visiting hours (it changes the orders only).
 * @param {any} producer @param {Translate} t @param {Date} now
 */
function hoursSummary(producer, t, now) {
  if (isOnVacation(producer) || isOpeningSoon(producer, israelToday(now))) return null;
  const today = israelNowParts(now).dayIndex;
  const special = producer.special_hours?.[israelToday(now)];
  const storeText = resolveStoreHours(producer);
  if (storeText) {
    return visitToday(producer, { storeText, today, special: Boolean(special) }, t);
  }
  if (getOrderWindowRanges(producer.order_window).length > 0 || special) {
    const ranges = normalizeDayEntries(special ? special.ranges : producer.order_window?.[ORDER_DAY_KEYS[today]]);
    return ranges.length > 0
      ? t("producer.detail.info.orders_today", { hours: todaysRangesText(ranges) })
      : t("producer.detail.info.no_orders_today");
  }
  const always = extraHoursOf(producer).find((e) => e.always_open);
  return always ? t(`producer.extra_hours.summary_always_open.${always.kind}`) : null;
}

/**
 * The one line under a closed row's title, or null.
 * @param {InfoRowKey} key @param {any} producer
 * @param {{ t: Translate, now: Date, cityLabel?: CityLabel }} context `cityLabel`
 *   prints a town in the page's language (lib/place-names-context.js)
 * @returns {string | null}
 */
export function infoRowSummary(key, producer, { t, now, cityLabel = (city) => city }) {
  if (key === "delivery") return deliverySummary(producer, t, cityLabel);
  if (key === "pickup") return pickupSummary(producer, t, cityLabel);
  if (key === "hours") return hoursSummary(producer, t, now);
  if (key === "location") return producer.city ? cityLabel(producer.city) : null;
  return null;
}

/**
 * The part of that line the open details do not say themselves. A row is open
 * after a tap, and always from lg, so what is in both would stand twice on one
 * screen: «לכל הארץ», the one town, and the pickup places are in the details;
 * the number of towns, the price of pickup and today's hours are not.
 * @param {InfoRowKey} key @param {any} producer
 * @param {{ t: Translate, now: Date, cityLabel?: CityLabel }} context
 * @returns {string | null}
 */
export function infoRowOpenSummary(key, producer, context) {
  if (key === "delivery") return !producer.delivery_nationwide && townsOf(producer).length > 1 ? infoRowSummary(key, producer, context) : null;
  if (key === "pickup" && pickupHasDetails(producer)) return context.t("group_buys.delivery.free");
  // MEH-4467: «ביקור בתיאום מראש» titles the hours right below.
  if (key === "hours" && resolveStoreHours(producer) && visitsByArrangement(producer)) return null;
  return infoRowSummary(key, producer, context);
}
