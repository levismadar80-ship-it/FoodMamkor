// @ts-check
/**
 * Module:   experience-draft
 * Purpose:  Put a «יש לכם מודעה על הסדנה או החוויה?» draft into the experience form's
 *           state: a field the draft fills replaces the form's value, a field
 *           it leaves empty keeps what the owner already typed.
 * Does NOT: call the server or save (components/FormFillBox.jsx reads,
 *           ExperienceForm saves through POST /experiences); pick «סוג מיקום»
 *           (MEH-2013: the owner decides) or the minimum to open; geocode — a
 *           drafted address clears lat/lng, so a pin is never kept under an
 *           address that is no longer it.
 * Related:  lib/form-draft.js (the shared field rule, and applyPlaceDraft:
 *           the category and pin checks, shared with the other place form) · lib/event-draft.js
 *           (the same shape for events) ·
 *           backend/app/data/form_maps/experience.json (the keys)
 * History:  MEH-3751 follow-up, 04/12 (creation)
 */

import { EXPERIENCE_CATEGORIES } from "@/lib/event-categories";
import { applyPlaceDraft, placeDraftKeys } from "@/lib/form-draft";

const KEYS = {
  text: ["title", "description", "city", "address", "event_date", "event_time", "requirements", "included"],
  number: ["duration_minutes", "price_per_person", "max_participants"],
};
const SPEC = { keys: KEYS, categories: new Set(EXPERIENCE_CATEGORIES.map((c) => c.key)), place: ["address", "city"], price: "price_per_person" };

/**
 * The form keys a draft fills.
 * @param {Record<string, unknown>} draft
 * @returns {string[]}
 */
export function experienceDraftKeys(draft) {
  return placeDraftKeys(draft, SPEC);
}

/**
 * @template {Record<string, any>} T
 * @param {T} form the form state
 * @param {Record<string, unknown>} draft the route's draft
 * @returns {T} the next form state
 */
export function applyExperienceDraft(form, draft) {
  return applyPlaceDraft(form, draft, SPEC);
}

/**
 * What the form sends: an empty field goes as null, and the page then says it
 * was not declared.
 * @param {{ included: string, allergens: string[] }} form
 */
export const foodPayload = (form) => ({
  included: form.included || null,
  allergens: form.allergens.length ? form.allergens : null,
});
