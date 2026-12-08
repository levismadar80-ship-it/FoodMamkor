// @ts-check
/**
 * Module:   form-draft
 * Purpose:  The one rule for putting a «fill the form from text» draft into a
 *           form's state (MEH-3751, rule of two): a text field the draft fills
 *           replaces the form's value, a whole number becomes the string an
 *           <input> holds, and a field the draft leaves empty keeps what the
 *           owner already typed.
 * Does NOT: know any form's own fields or checks (a product list, a category
 *           set, a map pin): lib/recipe-draft.js and lib/event-draft.js add
 *           those around it.
 * Related:  components/FormFillBox.jsx (reads the draft) ·
 *           backend/app/services/form_filler.py (writes it)
 * History:  MEH-3751 (creation, out of lib/recipe-draft.js) · 04/12
 *           (applyPlaceDraft / placeDraftKeys, out of lib/event-draft.js, for
 *           the experience form)
 */

/**
 * @typedef {{ text?: string[], number?: string[] }} DraftKeys
 *   text: keys taken as non-empty strings · number: keys taken as integers
 */

/**
 * The keys a draft fills, text keys first, each in the order given.
 * @param {Record<string, unknown>} draft
 * @param {DraftKeys} keys
 * @returns {string[]}
 */
export function filledKeys(draft, { text = [], number = [] }) {
  const isText = (/** @type {string} */ key) => typeof draft[key] === "string" && String(draft[key]).trim() !== "";
  const isNumber = (/** @type {string} */ key) => Number.isInteger(draft[key]);
  return [...text.filter(isText), ...number.filter(isNumber)];
}

/**
 * @template {Record<string, any>} T
 * @param {T} form the form state
 * @param {Record<string, unknown>} draft the route's draft
 * @param {DraftKeys} keys
 * @returns {T} the next form state
 */
export function applyDraftFields(form, draft, keys) {
  /** @type {Record<string, any>} */
  const next = { ...form };
  const numbers = new Set(keys.number ?? []);
  for (const key of filledKeys(draft, keys)) {
    next[key] = numbers.has(key) ? String(draft[key]) : draft[key];
  }
  return /** @type {T} */ (next);
}

/**
 * @typedef {{ keys: DraftKeys, categories: Set<string>, place: string[], price?: string }} PlaceForm
 *   keys: the plain fields · categories: the closed category set ·
 *   place: the fields that move the map pin (an address, a city) ·
 *   price: the price field; a draft that fills it unticks «מחיר בפנייה» (MEH-4423)
 */

/**
 * The keys a draft fills on a form with a category and a map pin (events,
 * experiences): the plain keys, plus `category` when the draft's is on the list.
 * @param {Record<string, unknown>} draft
 * @param {PlaceForm} spec
 * @returns {string[]}
 */
export function placeDraftKeys(draft, { keys, categories }) {
  const category = typeof draft.category === "string" && categories.has(draft.category);
  return [...filledKeys(draft, keys), ...(category ? ["category"] : [])];
}

/**
 * The shared rule plus the two checks of a form with a category and a pin
 * (rule of two, 04/12: events and experiences): a category off the list is
 * dropped, and a drafted place clears lat/lng, so a pin is never kept under an
 * address that is no longer it.
 * @template {Record<string, any>} T
 * @param {T} form the form state
 * @param {Record<string, unknown>} draft the route's draft
 * @param {PlaceForm} spec
 * @returns {T} the next form state
 */
export function applyPlaceDraft(form, draft, spec) {
  /** @type {Record<string, any>} */
  const next = applyDraftFields(form, draft, spec.keys);
  if (placeDraftKeys(draft, spec).includes("category")) next.category = draft.category;
  // MEH-4423: a drafted price and a ticked «מחיר בפנייה» would say two things.
  if (spec.price && filledKeys(draft, spec.keys).includes(spec.price)) next.price_on_request = false;
  if (spec.place.some((key) => next[key] !== form[key])) {
    next.lat = null;
    next.lng = null;
  }
  return /** @type {T} */ (next);
}
