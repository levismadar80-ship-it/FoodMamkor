// @ts-check
/**
 * Module:   assistant-change-rows
 * Purpose:  What a change the dashboard assistant prepared will save, as rows
 *           for the card with the «אישור השינוי» button (MEH-4900).
 * Inputs:   The change's own `arguments` (exactly what the button sends) and
 *           `known`: does the card have a name for this field.
 * Outputs:  rows [{ key, value, cleared }] in the order given, and `more`: true
 *           when something is saved that no named row shows (an emptied list,
 *           an hour with no day beside it), so the card says so.
 * Does NOT: name what an id points at (the assistant's answer above says it).
 * Related:  components/owner-assistant/OwnerAssistantChangeCard.jsx
 */

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOCK = /^(\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2})/;
/** Fields whose value is one of the tool's fixed code names, not her words. */
const CODED = new Set([
  "price_unit", "primary_contact_method", "registration_method", "location_type",
  "state", "status", "reason", "time_mode", "allergens", "may_contain", "type",
  "methods", "timing",
]);

/**
 * @param {unknown} args
 * @param {(key: string) => boolean} known
 */
export function changeRows(args, known) {
  /** @type {{ key: string, value: string, cleared: boolean }[]} */
  const rows = [];
  let more = false;
  /** @param {unknown} value @param {string} key */
  const read = (value, key) => {
    if (value === null || value === undefined || value === "") return;
    // An emptied list or an empty day is saved as such: closed, or none left.
    if (typeof value === "object" && Object.keys(value).length === 0) {
      more = true;
      return;
    }
    if (key === "clear" && Array.isArray(value)) {
      for (const field of value) {
        if (known(String(field))) rows.push({ key: String(field), value: "", cleared: true });
        else more = true;
      }
    } else if (Array.isArray(value)) value.forEach((v) => read(v, key));
    else if (typeof value === "object") Object.entries(value).forEach(([k, v]) => read(v, k));
    else if (typeof value === "string" && ID.test(value)) return;
    else if (typeof value === "string" && !CODED.has(key)) {
      rows.push({ key, value: value.trim(), cleared: false });
      // An hour or a date alone does not say what it is of.
      if (!known(key) && CLOCK.test(value)) more = true;
    }
    // A bare number says nothing without its field's name.
    else if (typeof value === "number" && known(key)) {
      rows.push({ key, value: String(key.endsWith("_agorot") ? value / 100 : value), cleared: false });
    } else more = true;
  };
  read(args, "");
  return { rows, more };
}
