// @ts-check
/**
 * Module:   order-style
 * Purpose:  «איך מזמינים אצלכם?» (MEH-4011): three answers, each a set of
 *           order settings the owner would otherwise pick one by one. Her tap
 *           fills the settings card and the hand-over windows; she still
 *           saves each card with its own button, and can change any value.
 * Does NOT: save anything, or store which answer she picked (no schema: the
 *           answer is read back from the saved settings, see styleOf).
 * Related:  components/dashboard/orders/OrderStyleQuestion.jsx (the question) ·
 *           OrderSettingsCard.jsx and OrderWindowsCard.jsx (the `style` prop) ·
 *           lib/category-taxonomy.js (the slugs).
 * History:  MEH-4011 (creation)
 */

/**
 * @typedef {{ id: "hours" | "coordinated" | "delivery", slot_minutes?: number,
 *   lead_time_hours?: number, auto_confirm?: boolean, fulfilment: "pickup" | "delivery" }} OrderStyle
 */

/** @type {Readonly<Record<OrderStyle["id"], Readonly<OrderStyle>>>} */
export const ORDER_STYLES = Object.freeze({
  // A bakery, a greengrocer: a customer picks an hour and comes.
  hours: Object.freeze({ id: "hours", slot_minutes: 60, lead_time_hours: 2, auto_confirm: true, fulfilment: "pickup" }),
  // A cake designer, a caterer: two days ahead, and she confirms each order.
  coordinated: Object.freeze({ id: "coordinated", slot_minutes: 120, lead_time_hours: 48, auto_confirm: false, fulfilment: "pickup" }),
  // She brings the order; only the windows change.
  delivery: Object.freeze({ id: "delivery", fulfilment: "delivery" }),
});

/** The per-slot cap auto-confirm starts with (OrderSettingsCard's switch too). */
export const DEFAULT_CAP = 3;

export const ORDER_STYLE_IDS = /** @type {const} */ (["hours", "coordinated", "delivery"]);

// Categories whose orders are made to order, so «בתיאום מראש» is the likely answer.
export const COORDINATED_CATEGORIES = Object.freeze(["cakes-desserts", "cooked-to-order"]);

/**
 * The answer a business of these categories most likely gives.
 * @param {{ slug?: string | null }[] | null | undefined} categories
 * @returns {OrderStyle["id"]}
 */
export function defaultStyleId(categories) {
  return (categories ?? []).some((c) => c?.slug && COORDINATED_CATEGORIES.includes(c.slug)) ? "coordinated" : "hours";
}

/**
 * The answer the saved settings and windows already match, or null.
 * @param {{ slot_minutes?: number, lead_time_hours?: number, auto_confirm?: boolean } | null | undefined} settings
 * @param {{ fulfilment?: string }[] | null | undefined} windows
 * @returns {OrderStyle["id"] | null}
 */
export function styleOf(settings, windows) {
  const rows = windows ?? [];
  if (rows.length > 0 && rows.every((row) => row.fulfilment === "delivery")) return "delivery";
  for (const id of /** @type {const} */ (["hours", "coordinated"])) {
    const style = ORDER_STYLES[id];
    if (settings && settings.slot_minutes === style.slot_minutes && settings.lead_time_hours === style.lead_time_hours
      && settings.auto_confirm === style.auto_confirm) return id;
  }
  return null;
}

/**
 * OrderSettingsCard's form after an answer: the timings and auto-confirm. Auto
 * on with no cap fills DEFAULT_CAP (the server needs one) and remembers the
 * empty field, as the switch does; auto off gives that field back.
 * @template {Record<string, any>} T
 * @param {T} form
 * @param {OrderStyle} style
 * @returns {T}
 */
export function applyStyle(form, style) {
  /** @type {Record<string, any>} */
  const next = { ...form };
  if (style.slot_minutes !== undefined) next.slot_minutes = style.slot_minutes;
  if (style.lead_time_hours !== undefined) next.lead_time_hours = style.lead_time_hours;
  if (style.auto_confirm === true && !form.auto_confirm) {
    Object.assign(next, { auto_confirm: true, capBefore: form.cap, cap: form.cap || String(DEFAULT_CAP) });
  } else if (style.auto_confirm === false && form.auto_confirm) {
    Object.assign(next, { auto_confirm: false, cap: form.capBefore ?? form.cap });
  }
  return /** @type {T} */ (next);
}
