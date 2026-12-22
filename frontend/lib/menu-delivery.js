// @ts-check
/**
 * Module:   menu-delivery
 * Purpose:  The delivery and pickup rows a catalog lists among its products
 *           (MEH-4590: «משלוח לגדרה 35 ₪»), on their way to the owner's
 *           delivery card: one row per name across reads, what each row means
 *           for the card as it stands, and the draft the card can add.
 * Does NOT: save or change a zone the owner already has — a town that sits in
 *           one of her zones keeps that zone's days, minimum and fee.
 * Related:  backend/app/services/menu_match.py split_delivery (the rows) ·
 *           edit/cards/DeliveryFromCatalog.jsx (shows them) ·
 *           edit/cards/DeliveryFill.jsx deliveryDraftPatch (applies the draft).
 * History:  MEH-4590 (creation).
 */
import { menuNameKey } from "@/lib/menu-batches";

/** @typedef {{ name: string, fee?: string | null, pickup?: boolean, cities?: string[] }} DeliveryRow */

/**
 * One row per name, the first one read.
 * @param {DeliveryRow[]} rows @returns {DeliveryRow[]}
 */
export function uniqueDelivery(rows) {
  /** @type {Map<string, DeliveryRow>} */
  const byName = new Map();
  for (const row of rows) {
    const key = menuNameKey(row.name);
    if (!byName.has(key)) byName.set(key, row);
  }
  return [...byName.values()];
}

/**
 * The card holds whole shekels; a fee with agorot is left for the owner.
 * @param {DeliveryRow} row @returns {number | null}
 */
export function wholeFee(row) {
  const fee = row.fee == null ? Number.NaN : Number(row.fee);
  return Number.isInteger(fee) ? fee : null;
}

/**
 * Each row with the towns it would add: a town goes to the first row that
 * names it, and one already in a zone of the card is not taken from it.
 * `state`: "new" adds a zone; "known" is there already; "unknown" names no
 * town we know; "pickup" is not a delivery area.
 * @param {DeliveryRow[]} rows
 * @param {{ cities: string[] }[]} zones the card's zones
 * @returns {(DeliveryRow & { state: "new" | "known" | "unknown" | "pickup", add: string[] })[]}
 */
export function planDelivery(rows, zones) {
  const taken = new Set(zones.flatMap((z) => z.cities));
  return rows.map((row) => {
    const cities = row.cities ?? [];
    const add = cities.filter((c) => !taken.has(c));
    if (row.pickup) return { ...row, state: "pickup", add: [] };
    if (cities.length === 0) return { ...row, state: "unknown", add };
    if (add.length === 0) return { ...row, state: "known", add };
    add.forEach((c) => taken.add(c));
    return { ...row, state: "new", add };
  });
}

/**
 * The «new» rows in the shape DeliveryFill's deliveryDraftPatch lays over the card.
 * @param {ReturnType<typeof planDelivery>} plan
 */
export function catalogDraft(plan) {
  return {
    zones: plan
      .filter((r) => r.state === "new")
      .map((r) => ({ cities: r.add, delivery_fee: wholeFee(r) })),
  };
}
