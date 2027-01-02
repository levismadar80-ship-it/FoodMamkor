// @ts-check
/**
 * Module:   business-twin-facts
 * Purpose:  The facts a business page shows, as Markdown lines for its twin
 *           (MEH-4735): status, contact, hours, delivery and pickup, payment,
 *           products with prices. ChatGPT-User and Claude-User get the twin
 *           instead of the page, and it said only the name, city and category.
 * Touches:  nothing — pure. A fact the business did not state gets no line.
 * Does NOT: fetch the business (lib/agent-md-twin.js) or show what an agent is
 *           not shown (email, second phone, owner's name, self-declared
 *           organic: services/mcp_business_out.py BUSINESS_FIELDS_NOT_SHOWN).
 * Related:  lib/agent-twins.js buildBusinessMd; components/DeliveryBlock.jsx,
 *           OrderWindowStrip.jsx, ProductPrice.jsx (the same facts, on the page).
 * History:  MEH-4735 (creation, 22/12/2026). MEH-4821: kashrut, the same
 *           three answers as the MCP server (services/kashrut_status.py); it
 *           used to be left to the server.
 */
import { distinctDeliveryTowns } from "./town-key.js";
import { createTranslator } from "next-intl";
import { getOpeningSoonDate, getVacationReturnDate } from "@/lib/producer-format";
import { pickupPointName } from "./pickup-point-name.js";
import { ALLERGEN_CODES, allergensDeclared } from "./allergens.js";
import { isOnVacation, visitsByArrangement } from "./availability.js";
import { CODE_TO_KEY } from "./badges.js";
import { contactHref } from "./contact-method.js";
import { resolveDeliveryFee } from "./delivery-fee.js";
import { areWeekDays, deliveryDayText } from "./delivery-days.js";
import { deliveryTimeMessage } from "./delivery-time.js";
import { extraHoursOf } from "./extra-hours.js";
import { DAY_KEYS, parseHours, resolveStoreHours, sameWeeklyHours } from "./hours.js";
import { formatDate } from "./format-date.js";
import { israelToday } from "./israel-date.js";
import { oneLine } from "./llms-txt.js";
import { agorotToShekels } from "./money.js";
import { cutoffOfRow, daysOfRow } from "./next-delivery.js";
import { getUpcomingSpecialDates, ORDER_DAY_KEYS } from "./order-window-status.js";
import { paymentAnswer } from "./payment-info.js";
import { pickupNoteText } from "./pickup-note-link.js";
import { productDietKeys } from "./product-diet-keys.js";
import { priceNow, productUnitLabel } from "./product-price.js";
import { sizeAgorotNow, variantsOf } from "./product-variants.js";
import { availabilityLine } from "./product-weekdays.js";
import { hasDeliverySection } from "./quick-answers.js";
import { formatPrice, priceLabelText } from "./utils.js";
import { rangesText, weekHoursText, weekWindowText } from "./week-hours-text.js";
import { MESSAGES } from "../i18n/messages.js";

const HOURS = "producer.detail.hours";
const WINDOW = "producer.detail.order_window";
const DELIVERY = "group_buys.delivery";
const PRODUCTS = "producer.detail.sections.products";

/** @typedef {(key: string, values?: Record<string, any>) => string} T */

/** @type {Record<string, T>} */
const translators = {};

/** @param {"he" | "en"} locale @returns {T} */
function translator(locale) {
  // next-intl types keys per namespace; this module reads several of them.
  translators[locale] ??= /** @type {any} */ (createTranslator({ locale, messages: MESSAGES[locale] }));
  return translators[locale];
}

/** The page isolates its dates for RTL; plain text needs no isolation marks. @param {string} s */
const plainDate = (s) => s.replace(/[\u2068\u2069]/g, "");
/** @param {string} title @param {string[]} lines */
const section = (title, lines) => (lines.length ? ["", `## ${title}`, "", ...lines] : []);
/** @param {Array<string | null | undefined | false>} parts @param {string} [sep] */
const joined = (parts, sep = " · ") => parts.filter(Boolean).join(sep);

/**
 * «בחופשה · חוזרים ב־…» or «נפתח ב־…», or null when it takes orders as usual.
 * @param {any} p @param {"he" | "en"} locale @param {Date} now
 */
export function twinStatusLine(p, locale, now) {
  const t = translator(locale);
  if (isOnVacation(p)) {
    const date = getVacationReturnDate(p, locale);
    return date
      ? plainDate(t("producer.detail.header.status.vacation", { date }))
      : t("producer.detail.header.status.vacation_no_date");
  }
  const date = getOpeningSoonDate(p, locale, israelToday(now));
  return date ? plainDate(t("producer.detail.header.status.opening_soon", { date })) : null;
}

/** @param {any} p @param {"he" | "en"} locale */
export function contactLines(p, locale) {
  const t = translator(locale);
  const aria = "producer.detail.contact_card.aria";
  /** @type {[string, any][]} */
  const rows = [
    [t("settings.locations.form.phone_label"), p.phone],
    [t(`${aria}.website`), contactHref("website", p)],
    [t(`${aria}.external_order`), contactHref("external_order", p)],
    [t(`${aria}.reservation`), contactHref("reservation", p)],
  ];
  return rows.filter(([, value]) => oneLine(value)).map(([label, value]) => `- ${label}: ${oneLine(value)}`);
}

/**
 * A certificate the site checked and that is in force, or the owner's word
 * that there is none. Nobody said: no line.
 * @param {any} p @param {"he" | "en"} locale
 */
export function kashrutLines(p, locale) {
  const t = translator(locale);
  if (p.has_current_kashrut) {
    const names = (p.kashrut_badges ?? [])
      .map((/** @type {keyof typeof CODE_TO_KEY} */ code) => CODE_TO_KEY[code])
      .filter(Boolean)
      .map((/** @type {string} */ key) => t(`kashrut.badges.${key}.label`));
    return [`- ${joined([t("filter_axes.kosher.label"), names.join(", ")], ": ")}`];
  }
  return p.no_kashrut_certificate ? [`- ${t("filter_axes.no_kashrut_certificate.label")}`] : [];
}

/** @param {any} entry @param {T} t */
function specialText(entry, t) {
  const hours = entry.closed && !entry.asUsual ? t(`${WINDOW}.special_closed`) : rangesText(entry.ranges);
  return joined([
    `${entry.date.split("-").reverse().join("/")}:`,
    entry.asUsual ? t(`${WINDOW}.special_as_usual`) : hours,
    entry.note && `(${oneLine(entry.note)})`,
  ], " ");
}

/** @param {any} p @param {T} t @param {Date} now */
function twinHoursLines(p, t, now) {
  const orders = weekWindowText(p.order_window, t);
  const stored = resolveStoreHours(p);
  const visit = stored ? weekHoursText(oneLine(stored), t) : "";
  const special = getUpcomingSpecialDates(p.special_hours, now);
  const arranged = visitsByArrangement(p);
  const visitLabel = t(`${HOURS}.${arranged ? "label_visit_arranged" : "label_visit"}`);
  const orderMap = Object.fromEntries(
    ORDER_DAY_KEYS.map((key, i) => [i, p.order_window?.[key]]).filter(([, day]) => Array.isArray(day) && day.length),
  );
  const same = Boolean(orders && !special.length && sameWeeklyHours(orderMap, parseHours(stored)));
  return [
    ...(orders ? [`- ${t(`${HOURS}.${same ? "label_both" : "label_orders"}`)}: ${orders}`] : []),
    ...(p.order_lead_days ? [`- ${t("producer.detail.header.order_lead", { days: p.order_lead_days })}`] : []),
    ...(visit && !same ? [`- ${visitLabel}: ${visit}`] : []),
    ...(arranged && !visit ? [`- ${visitLabel}`] : []),
    ...(special.length ? [`- ${t(`${WINDOW}.special_heading`)}: ${special.map((d) => specialText(d, t)).join(" · ")}`] : []),
    ...extraHoursOf(p).map((x) => {
      const when = x.always_open ? t("producer.extra_hours.always_open") : weekWindowText(x.hours, t);
      return `- ${joined([t(`producer.extra_hours.kinds.${x.kind}`), when], ": ")}`;
    }),
  ];
}

/** Delivery time and order cutoff, as on the page. @param {any} row @param {T} t */
function timeTerms(row, t) {
  const time = deliveryTimeMessage(row.delivery_days_min, row.delivery_days_max);
  const cutoff = cutoffOfRow(row);
  return [
    // Plain Markdown for a reader that is not a screen: no direction marks.
    time && t(`${DELIVERY}.${time.key}`, time.values).replace(/[\u2066\u2069]/g, ""),
    cutoff && t(`${DELIVERY}.order_cutoff`, { day: t(`opening_hours.weekdays.${DAY_KEYS[cutoff.dayIndex]}`), time: cutoff.close }),
  ];
}

/** «משלוח: a price, then the free-over sum»; 0 is a stated free delivery. @param {any} cost @param {T} t */
function costTerms({ fee, from = false, freeAbove, minOrder }, t) {
  const free = fee === 0 && !from;
  const amount = formatPrice(fee);
  return [
    free ? t(`${DELIVERY}.fee_free`) : amount && t(`${DELIVERY}.${from ? "fee_from" : "fee"}`, { amount }),
    typeof freeAbove === "number" && !free && t(`${DELIVERY}.free_above`, { amount: formatPrice(freeAbove) }),
    minOrder ? `${t(`${DELIVERY}.min_order`)} ${formatPrice(minOrder)}` : null,
  ];
}

/** The stored (Hebrew) days in the page's language. @param {string[]} days @param {"he" | "en"} locale */
const dayNames = (days, locale) => days.map((day) => deliveryDayText(day, locale)).join(", ");

/** @param {string[]} days @param {T} t @param {"he" | "en"} locale */
function dayTerm(days, t, locale) {
  if (!days.length) return null;
  const key = !areWeekDays(days) ? "dispatch_text" : days.length === 1 ? "delivery_day_label" : "delivery_day_group";
  return t(`${DELIVERY}.${key}`, { day: dayNames(days, locale) });
}

/** Towns on the same terms share one line. @param {any} p @param {T} t @param {"he" | "en"} locale @param {boolean} ownFee */
function areaLines(p, t, locale, ownFee) {
  /** @type {Map<string, {city: string}[]>} */
  const towns = new Map();
  for (const area of p.delivery_areas || []) {
    if (!oneLine(area?.city)) continue;
    const fee = area.delivery_fee ?? p.delivery_fee ?? null;
    const days = daysOfRow(area);
    // A free threshold means nothing in a town whose delivery is already free.
    const terms = costTerms({ fee: ownFee ? fee : null, freeAbove: fee === 0 ? null : area.free_delivery_above, minOrder: area.min_order }, t);
    const key = joined([
      oneLine(area.zone_name),
      ...terms,
      dayTerm(days, t, locale),
      ...timeTerms(area, t),
    ]);
    if (!towns.has(key)) towns.set(key, []);
    towns.get(key)?.push({ city: oneLine(area.city) });
  }
  return [...towns].map(([terms, cities]) => `- ${joined([distinctDeliveryTowns(cities).join(", "), terms], ": ")}`);
}

/** @param {any} loc @param {T} t @param {"he" | "en"} locale */
function pickupLine(loc, t, locale) {
  const days = (loc.pickup_days || []).filter(Boolean);
  const hours = loc.opening_hours ? weekHoursText(oneLine(loc.opening_hours), t) : "";
  const place = pickupPointName({ label: oneLine(loc.label), city: oneLine(loc.city) });
  // A name or hours that already say the pickup days make the days line a repeat.
  const showDays = days.length > 0 && !days.every((/** @type {string} */ d) => `${place} ${hours}`.includes(d));
  return `- ${t(`${DELIVERY}.pickup`)}: ${joined([
    place,
    hours,
    showDays ? t(`${DELIVERY}.pickup_days`, { count: days.length, days: dayNames(days, locale) }) : null,
    ...timeTerms({ order_cutoff_day: loc.order_cutoff_day, order_cutoff_time: loc.order_cutoff_time }, t),
    // The invite to a WhatsApp group stays on the page (BUSINESS_FIELDS_NOT_SHOWN).
    oneLine(pickupNoteText(loc.pickup_note, loc.pickup_group_url)),
  ])}`;
}

/** @param {any} p @param {T} t @param {"he" | "en"} locale */
function deliveryLines(p, t, locale) {
  if (!hasDeliverySection(p)) return [];
  const nationwide = Boolean(p.delivery_nationwide);
  // Nationwide, the terms listed are those of the named zones (NationwideZones.jsx).
  const areas = (p.delivery_areas || []).filter((/** @type {any} */ a) => !nationwide || a?.zone_name);
  const { fee, from } = resolveDeliveryFee(p.delivery_fee, nationwide ? [] : areas);
  const excluded = (p.delivery_excluded_cities || []).filter(Boolean);
  const reach = excluded.length
    ? t(`${DELIVERY}.nationwide_except`, { cities: excluded.join(", ") })
    : t(`${DELIVERY}.nationwide`);
  const terms = joined([
    ...costTerms({ fee, from, freeAbove: p.free_delivery_above, minOrder: p.delivery_min_order }, t),
    ...timeTerms({ delivery_days_min: p.delivery_days_min, delivery_days_max: p.delivery_days_max }, t),
  ]);
  // The town rows carry a fee only where one line cannot: fees that differ.
  const fees = new Set(areas.map((/** @type {any} */ a) => a.delivery_fee ?? p.delivery_fee ?? null));
  const rows = areaLines({ ...p, delivery_areas: areas }, t, locale, nationwide || fees.size > 1);
  const points = (p.locations || []).filter((/** @type {any} */ l) => l?.kind === "pickup" || l?.kind === "market_stand");
  return [
    ...(nationwide ? [`- ${reach}`] : []),
    ...(terms ? [`- ${terms}`] : []),
    ...(nationwide && rows.length ? [`- ${t(`${DELIVERY}.zones_other_terms`)}`] : []),
    ...rows,
    ...(p.offers_delivery && !nationwide && !rows.length ? [`- ${t(`${DELIVERY}.arranged`)}`] : []),
    ...points.map((/** @type {any} */ l) => pickupLine(l, t, locale)),
    ...(p.pickup_points && !points.length ? [`- ${t(`${DELIVERY}.pickup`)}`] : []),
  ];
}

/** @param {any} p @param {T} t */
function paymentLines(p, t) {
  const answer = paymentAnswer(p.payment_info);
  if (!answer) return [];
  const chips = "whatsapp.question_chips";
  return [
    `- ${joined([
      answer.methods.map((/** @type {string} */ m) => t(`${chips}.payment_methods.${m}`)).join(", "),
      answer.timing && t(`${chips}.payment_timing.${answer.timing}`),
      oneLine(answer.note),
    ])}`,
  ];
}

/** The price as the product row prints it, with the last day of a running sale;
 *  none at all is «מחיר בפנייה». @param {any} product @param {T} t @param {Date} now @param {"he" | "en"} locale */
function twinPriceText(product, t, now, locale) {
  const price = priceNow(product, now);
  if (!price) return oneLine(priceLabelText(product.price_range)) || t("product_price.varies");
  const unit = productUnitLabel(product, (key) => t(`price_unit.${key}`));
  const text = `${price.from ? t("product_variants.from") : ""}${joined([price.text, unit], " ")}`;
  if (!price.sale?.ends_at) return text;
  return `${text} (${t("product_variants.sale_until", { date: formatDate(price.sale.ends_at, locale, "dayMonthShort") })})`;
}

/** What the owner declared, with her detail in brackets («גלוטן (כוסמין)»). @param {any} product @param {T} t */
function allergenTerms(product, t) {
  /** @type {Record<string, any>} */
  const detail = { gluten: product.gluten_detail, tree_nuts: product.nuts_detail };
  const known = (/** @type {any} */ codes) => (codes || []).filter((/** @type {string} */ c) => ALLERGEN_CODES.includes(c));
  const contains = known(product.allergens);
  const may = known(product.may_contain).filter((/** @type {string} */ c) => !contains.includes(c));
  const list = (/** @type {string[]} */ codes) =>
    codes
      .map((c) => joined([t(`settings.products.form.allergen_${c}`), oneLine(detail[c]) && `(${oneLine(detail[c])})`], " "))
      .join(", ");
  return [
    contains.length ? t(`${PRODUCTS}.facts.contains`, { list: list(contains) }) : null,
    may.length ? t("settings.products.form.may_contain_line", { list: list(may) }) : null,
    product.no_allergens && !contains.length && !may.length ? t("settings.products.form.no_allergens_line") : null,
  ];
}

/** A size with its price now (the product's when it has none of its own), or «אזל כרגע». @param {any} v @param {any} product @param {T} t @param {Date} now */
const variantText = (v, product, t, now) => {
  const agorot = sizeAgorotNow(product, v, now);
  return joined([
    oneLine(v.name),
    agorot === null ? priceNow({ ...product, variants: [] }, now)?.text : formatPrice(agorotToShekels(agorot)),
    v.in_stock === false && `(${t("producer.detail.order_cart.sold_out")})`,
  ], " ");
};

/** What more units cost (three for a hundred), in the product row's words; the server sends only what applies now. @param {any} product @param {T} t */
const quantityDeals = (product, t) =>
  joined([
    product.multi_buy && t("product_variants.multi_buy", { qty: product.multi_buy.qty, price: formatPrice(agorotToShekels(product.multi_buy.price_agorot)) ?? "" }),
    ...(product.qty_discounts ?? []).map((/** @type {{ min_qty: number, percent: number }} */ step) => t("product_variants.qty_discount", { percent: step.percent, qty: step.min_qty })),
  ], ", ");

/** @param {any} product @param {T} t @param {"he" | "en"} locale @param {Date} now */
function productLine(product, t, locale, now) {
  const variants = variantsOf(product);
  return `- ${joined([
    `${oneLine(product.name)}: ${twinPriceText(product, t, now, locale)}`,
    quantityDeals(product, t),
    product.sold_out && t("producer.detail.order_cart.sold_out"),
    variants.length > 1 && variants.map((v) => variantText(v, product, t, now)).join(", "),
    oneLine(product.description),
    availabilityLine(product, (key, values) => t(`product_weekdays.${key}`, values), locale),
    productDietKeys(product).map((key) => t(`${PRODUCTS}.diet.${key}`)).join(", "),
    ...allergenTerms(product, t),
    product.contains_alcohol && t(`${PRODUCTS}.alcohol_warning.${product.alcohol_strong ? "strong" : "mild"}`),
  ])}`;
}

/** «ללא גלוטן» on a product is half the answer for a coeliac: the page always
 * says what else the kitchen handles, products or not. @param {any} p @param {T} t */
const glutenFacilityLine = (p, t) =>
  ["shared", "dedicated"].includes(p.gluten_free_facility)
    ? t(`producer.detail.header.gluten_facility.${p.gluten_free_facility}`)
    : null;

/** @param {any} p @param {T} t @param {"he" | "en"} locale @param {Date} now */
function productLines(p, t, locale, now) {
  const rows = (p.products || []).filter((/** @type {any} */ x) => oneLine(x?.name));
  // As on the page: the question to ask, only while a product has no allergen answer.
  const askAllergens = rows.some((/** @type {any} */ x) => !allergensDeclared(x));
  const notes = [askAllergens && t(`${PRODUCTS}.allergens_note`), glutenFacilityLine(p, t)].filter(Boolean);
  const lines = rows.map((/** @type {any} */ x) => productLine(x, t, locale, now));
  return [...lines, ...(lines.length && notes.length ? [""] : []), ...notes.flatMap((n, i) => (i ? ["", n] : [n]))];
}

/**
 * The sections under the business's name, each only when it has a line.
 * @param {any} p a catalog row, or the whole by-slug payload (products, payment)
 * @param {"he" | "en"} locale
 * @param {Date} now
 * @returns {string[]}
 */
export function businessSections(p, locale, now) {
  const t = translator(locale);
  return [
    ...section(t(`${HOURS}.heading`), twinHoursLines(p, t, now)),
    ...section(t(`${DELIVERY}.heading`), deliveryLines(p, t, locale)),
    ...section(t("whatsapp.question_chips.payment_q"), paymentLines(p, t)),
    ...section(t(`${PRODUCTS}.heading`), productLines(p, t, locale, now)),
  ];
}

/** «איסוף — שוק האיכרים» under the heading «איסוף עצמי» says it twice. */
const PICKUP_WORD = /^(?:איסוף(?: עצמי)?|pick-?up)\s*[\p{Pd}:]\s*/iu;

/**
 * The same facts for the owner's monthly «הכול נכון?» page (MEH-4467): only
 * what goes stale (hours, delivery and pickup, prices, phone), no descriptions.
 * @param {any} p the business's detail payload
 * @param {"he" | "en"} locale
 * @param {Date} now
 * @returns {{ title: string, lines: string[] }[]}
 */
export function factsToConfirm(p, locale, now) {
  const t = translator(locale);
  const prices = (p.products || [])
    .filter((/** @type {any} */ x) => oneLine(x?.name))
    .map((/** @type {any} */ x) => `${oneLine(x.name)}: ${joined([twinPriceText(x, t, now, locale), quantityDeals(x, t)])}`);
  const status = twinStatusLine(p, locale, now);
  const bare = (/** @type {string[]} */ lines) => lines.map((line) => line.replace(/^- /, ""));
  // Nine pickup places say «איסוף עצמי» once, as their heading.
  const delivery = bare(deliveryLines(p, t, locale));
  const pickup = `${t(`${DELIVERY}.pickup`)}: `;
  // A shop with no pickup place saved says only «איסוף עצמי»: that is pickup too, not delivery.
  const isPickup = (/** @type {string} */ line) => `${line}: `.startsWith(pickup);
  return [
    { title: t(`${HOURS}.heading`), lines: [...(status ? [status] : []), ...bare(twinHoursLines(p, t, now))] },
    { title: t(`${DELIVERY}.heading`), lines: delivery.filter((line) => !isPickup(line)) },
    { title: t(`${DELIVERY}.pickup`), lines: delivery.filter(isPickup).map((line) => line.slice(pickup.length).replace(PICKUP_WORD, "") || line) },
    { title: t(`${PRODUCTS}.heading`), lines: prices },
    { title: t("settings.locations.form.phone_label"), lines: [oneLine(p.phone)].filter(Boolean) },
  ].filter((group) => group.lines.length > 0);
}
