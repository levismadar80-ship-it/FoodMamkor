// @ts-check
/**
 * Module:   group-buy-draft
 * Purpose:  Put a «יש לכם מודעה על קבוצת הרכישה?» draft into the group-buy
 *           form's state: a field the draft fills replaces the form's value, a
 *           field it leaves empty keeps what the owner already typed. The
 *           deadline is one «YYYY-MM-DDTHH:MM» value, so it is filled only
 *           when the draft has both its day and its hour.
 * Does NOT: call the server or save (components/FormFillBox.jsx reads, the
 *           group-buys page saves through POST /group-buys); fill the pickup
 *           window, the allergens or the pickup point (the owner picks them).
 * Related:  lib/form-draft.js (the shared field rule) ·
 *           components/ui/DateTimeField.jsx (the deadline's value) ·
 *           backend/app/data/form_maps/group_buy.json (the keys)
 * History:  MEH-3751 follow-up, 04/12 (creation)
 */

import { applyDraftFields } from "@/lib/form-draft";

const KEYS = {
  text: ["title", "description", "product_name", "unit", "city", "pickup_note", "delivery_note"],
  number: ["price_per_unit_regular", "price_per_unit_group", "min_participants", "max_participants"],
};

/** @param {Record<string, unknown>} draft */
function deadline(draft) {
  const { deadline_date: day, deadline_time: hour } = draft;
  return typeof day === "string" && day && typeof hour === "string" && hour ? `${day}T${hour}` : null;
}

/**
 * @template {Record<string, any>} T
 * @param {T} form the form state
 * @param {Record<string, unknown>} draft the route's draft
 * @returns {T} the next form state
 */
export function applyGroupBuyDraft(form, draft) {
  /** @type {Record<string, any>} */
  const next = applyDraftFields(form, draft, KEYS);
  const when = deadline(draft);
  if (when) next.deadline = when;
  return /** @type {T} */ (next);
}
