// @ts-check
/**
 * Module:   photo-ideas
 * Purpose:  What a business should photograph, by the kind of business it is:
 *           picks the group of three ideas the owner's «תמונות» card shows
 *           while the gallery is thin.
 * Does NOT: hold copy (messages `dashboard.producer.images.ideas.<group>`), or
 *           know what is in a photo: the ideas never say something is missing.
 * Related:  components/dashboard/PhotoIdeas.jsx; lib/join-types.js (the six
 *           /join pages, which leave out the non-food categories and split
 *           cakes from bread, so it could not serve here).
 * History:  MEH-4826 (creation, 25/12/2026).
 */

/** From this many photos on, the card goes back to the general tips. */
export const PHOTO_IDEAS_UNTIL = 5;

/** Site category slug → group. PhotoIdeas.test.jsx fails on a category with no group. */
const GROUP_OF = new Map([
  ["veg", "fresh"],
  ["fruit", "fresh"],
  ["eggs", "fresh"],
  ["bread", "baked"],
  ["cakes-desserts", "baked"],
  ["prepared", "kitchen"],
  ["cooked-to-order", "kitchen"],
  ["dairy", "shelf"],
  ["ferments", "shelf"],
  ["drinks", "shelf"],
  ["spices", "shelf"],
  ["herbs", "shelf"],
  ["chocolate", "shelf"],
  ["oil", "shelf"],
  ["honey", "shelf"],
  ["fish", "shelf"],
  ["meat", "shelf"],
  ["coffee", "shelf"],
  ["care", "care"],
  ["cosmetics", "care"],
  ["candles", "care"],
]);

/**
 * The group most of the business's categories belong to; on a tie, the one
 * her first category belongs to.
 *
 * @param {{ kind?: string | null, categories?: Array<{ slug?: string | null }> | null } | null | undefined} profile
 * @returns {string}
 */
export function photoIdeasGroup(profile) {
  if (profile?.kind === "organizer") return "market";
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const category of profile?.categories ?? []) {
    const group = GROUP_OF.get(category?.slug ?? "");
    if (group) counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  let best = "general";
  let most = 0;
  for (const [group, count] of counts) {
    if (count > most) [best, most] = [group, count];
  }
  return best;
}
