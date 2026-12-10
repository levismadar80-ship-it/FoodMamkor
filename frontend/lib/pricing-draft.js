// @ts-check
/**
 * Module:   pricing-draft
 * Purpose:  «ספרו במילים» on the pricing calculator (MEH-4124 v2): turns the
 *           server's draft (POST /pricing/ai-fill) into the calculator's
 *           field values, and names what the text left out so the screen can
 *           ask for it.
 * Related:  lib/pricing-calculator.js parseCostInput (REUSES: how a field reads).
 * Does NOT: read the text (backend/app/services/pricing_reader.py) or price
 *           (lib/pricing-calculator.js).
 */

import { parseCostInput } from "@/lib/pricing-calculator";

/** Fields whose words change when a pack is sold (10/12): «אריזה לכל מארז». */
export const PACK_WORDED = ["packaging", "quantity"];

/** Fields whose words change when she sells by weight (10/12): «כמה קילו». */
export const KG_WORDED = ["units", "quantity", "wastePct", "packaging"];

/**
 * The copy key of a field's label and helper: per kilo when she sells by
 * weight, per pack when one is sold.
 * @param {string} field @param {boolean} packed @param {boolean} [byWeight]
 */
export function fieldKey(field, packed, byWeight = false) {
  if (byWeight && KG_WORDED.includes(field)) return `fields_kg.${field}`;
  return packed && PACK_WORDED.includes(field) ? `fields_pack.${field}` : `fields.${field}`;
}

/** Draft key → calculator field. */
const DRAFT_FIELDS = {
  ingredients: "ingredients",
  units: "units",
  waste_pct: "wastePct",
  minutes: "minutes",
  hourly_rate: "hourlyRate",
  packaging: "packaging",
  delivery: "delivery",
  quantity: "quantity",
  overhead_pct: "overheadPct",
  profit_pct: "profitPct",
  fee_pct: "feePct",
  pack_size: "packSize",
};

/** The costs a price cannot be right without. One the text does not give is
 * asked for, and emptied while it still holds the example's number (that
 * number would read as hers); a number she typed or an earlier fill gave stays. */
const COST_FIELDS = ["ingredients", "units", "minutes", "hourlyRate", "packaging"];

/**
 * @param {Record<string, string>} values the calculator's values now
 * @param {Record<string, unknown>} draft the server's draft
 * @param {Record<string, string>} example the calculator's starting numbers
 * @returns {{ values: Record<string, string>, filled: number, missing: string[],
 *   event: boolean | null, vat: boolean | null }}
 *   event/vat: null = the text did not say, keep the current choice
 */
export function applyDraft(values, draft, example) {
  const next = { ...values };
  let filled = 0;
  for (const [key, field] of Object.entries(DRAFT_FIELDS)) {
    const v = draft[key];
    if (typeof v === "number") {
      next[field] = String(v);
      filled += 1;
    }
  }
  const missing = COST_FIELDS.filter((f) => typeof draft[reverseKey(f)] !== "number" && next[f] === example[f]);
  for (const f of missing) next[f] = "";
  const event = typeof draft.quantity === "number" || typeof draft.delivery === "number" ? true : null;
  const vat = draft.vat === "licensed" ? true : draft.vat === "exempt" ? false : null;
  if (vat !== null) filled += 1;
  // Asked to price an event with no quantity: the quantity is a question too.
  if (event && typeof draft.quantity !== "number") missing.push("quantity");
  return { values: next, filled, missing, event, vat };
}

/** @param {string} field */
function reverseKey(field) {
  return Object.keys(DRAFT_FIELDS).find((k) => DRAFT_FIELDS[/** @type {keyof typeof DRAFT_FIELDS} */ (k)] === field) ?? field;
}

/**
 * The calculator fields a draft gives a number for.
 * @param {Record<string, unknown>} draft
 * @returns {string[]}
 */
export function draftFields(draft) {
  return Object.entries(DRAFT_FIELDS).filter(([key]) => typeof draft[key] === "number").map(([, field]) => field);
}

/**
 * The calculator's numbers as the server's `now` (draft keys): what a
 * question's answer may use. An empty or unreadable field is null, and so is
 * one that still holds the example's number she never typed or filled
 * (10/12: an answer told her «המחשבון ממולא בערכים שלכם» over the jam-jar
 * example). `own` absent = every field counts as hers.
 * @param {Record<string, string>} values
 * @param {Set<string>} [own] fields she typed or a fill gave
 * @returns {Record<string, number | null>}
 */
export function nowFrom(values, own) {
  /** @type {Record<string, number | null>} */
  const now = {};
  for (const [key, field] of Object.entries(DRAFT_FIELDS)) {
    const n = parseCostInput(values[field]);
    const empty = String(values[field] ?? "").trim() === "" || Number.isNaN(n);
    now[key] = empty || (own && !own.has(field)) ? null : n;
  }
  return now;
}
