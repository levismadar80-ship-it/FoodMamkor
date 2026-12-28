// @ts-check
/**
 * MEH-2602: the ONE reading of "what does delivery cost" for a business —
 * shared by the discovery card and the business page's DeliveryBlock.
 *
 * The staging sweep (29/10) found the card saying «25₪» (the producer-level
 * rate) while the page said «מ-20₪» (the cheapest per-area override): two
 * surfaces, two derivations of one fact. Both now call this.
 *
 * Per-area `delivery_fee` is an OVERRIDE with the producer rate as fallback
 * (MEH-1772). `??` throughout: 0 is a real fee («משלוח חינם»), not absence.
 *   - effective fees differ  → { fee: cheapest, from: true }  («משלוח מ-…»)
 *   - all areas agree        → { fee: that value, from: false }
 *   - no area states a fee   → { fee: producer rate (or null), from: false }
 *   - SOME areas have no effective fee (no override, no producer rate)
 *                            → { fee: null, from: false }
 *
 * MEH-3968: the last case used to drop the unstated areas, so [0, ∅, ∅] read
 * as "every area agrees on 0" and the page said «משלוח חינם» for all cities.
 * A price stated for some areas is not a price for the business; the per-area
 * rows carry it instead (DeliveryBlock treats ∅ as a distinct value there).
 *
 * @param {number|null|undefined} producerFee
 * @param {Array<{delivery_fee?: number|null}>} areas
 * @returns {{ fee: number|null, from: boolean }}
 */
export function resolveDeliveryFee(producerFee, areas = []) {
  const fallback = producerFee ?? null;
  const resolved = (areas || []).filter(Boolean).map((a) => a.delivery_fee ?? fallback);
  const effective = resolved.filter((f) => f != null);
  if (effective.length > 0 && effective.length < resolved.length) {
    return { fee: null, from: false };
  }
  const distinct = new Set(effective);
  if (distinct.size > 1) return { fee: Math.min(...effective), from: true };
  if (distinct.size === 1) return { fee: effective[0], from: false };
  return { fee: fallback, from: false };
}

/**
 * The delivery minimum a card may state for the whole business: only when it is
 * the same everywhere it delivers. A city's own minimum replaces the business's
 * (product_order_delivery._min_order), so with different ones the card, which
 * has no city, says nothing. A nationwide business also delivers outside its rows.
 * An order on the site must reach the site's own minimum too, so the higher counts.
 * @param {{ site_order_minimum_agorot?: number|null, delivery_min_order?: number|null, delivery_nationwide?: boolean|null, delivery_areas?: Array<{min_order?: number|null}|null>|null }} producer
 * @returns {number|null}
 */
export function resolveDeliveryMinimum(producer) {
  const own = producer.delivery_min_order ?? 0;
  const site = (producer.site_order_minimum_agorot ?? 0) / 100;
  const stated = (producer.delivery_areas ?? []).filter((area) => area != null).map((area) => area.min_order ?? own);
  if (!stated.length || producer.delivery_nationwide) stated.push(own);
  const all = new Set(stated.map((minimum) => Math.max(minimum, site)));
  const [only] = all;
  return all.size === 1 && only ? only : null;
}

/** The photos a card can show: the large card turns between them (CardPhotoSwipe.jsx). */
export const CARD_PHOTOS = 3;

/** @param {Record<string, any>} location */
function withoutNullFields(location) {
  if (!location || typeof location !== "object") return location;
  return Object.fromEntries(Object.entries(location).filter(([, value]) => value !== null));
}

/**
 * MEH-4088: a card row without the fields no card reads (see slimCardList).
 * The same row type comes back: only optional fields are dropped or shortened.
 * @template {Record<string, any>} R
 * @param {R} row
 * @returns {R}
 */
function dropUnreadCardFields(row) {
  /** @type {Record<string, any>} */
  const out = { ...row };
  delete out.description;
  if (Array.isArray(out.images) && out.images.length > CARD_PHOTOS) out.images = out.images.slice(0, CARD_PHOTOS);
  if (Array.isArray(out.locations)) out.locations = out.locations.map(withoutNullFields);
  return /** @type {R} */ (out);
}

/**
 * MEH-3891: a list page's first paint (home, /producers) carried every card's
 * full delivery_areas, and one business with 191 cities (62 KB) put the home
 * page over the Lighthouse byte budget. A card reads those rows only through
 * resolveDeliveryFee and resolveDeliveryMinimum above, whose answers depend only
 * on the SET of per-area fees and minimums. So the server page keeps the first row
 * of each distinct pair: the card
 * shows exactly what it showed with the full list, at a fraction of the bytes.
 * A row that is free from an order total is kept beside a same-fee row that is
 * not: the «משלוח חינם» gate reads it (producer-filters.js, MEH-4074).
 * `delivery_count` comes from the server and is not touched. The business page
 * and every client-side fetch still get the full list.
 *
 * Only for the server-rendered default lists. A list fetched with a city
 * filter is rendered from client fetches, which keep their rows (the region
 * fallback reads delivery days per city, HomeProducersGrid.jsx).
 *
 * @template {{ delivery_areas?: Array<{delivery_fee?: number|null, free_delivery_above?: number|null, min_order?: number|null}|null>|null }} P
 * @param {P[]|null|undefined} list
 * @returns {P[]|null|undefined}
 */
export function slimCardList(list) {
  if (!Array.isArray(list)) return list;
  return list.map((producer) => {
    if (!producer || typeof producer !== "object") return producer;
    /** @type {any} */
    let slim = producer;
    const areas = producer.delivery_areas;
    if (Array.isArray(areas) && areas.length >= 2) {
      const seen = new Set();
      const kept = areas.filter((area) => {
        if (!area) return false;
        // The total itself, not only whether there is one: the card compares
        // each city's total with the business's (ProducerCard, 26/12).
        const key = `${area.delivery_fee ?? ""}|${area.free_delivery_above ?? ""}|${area.min_order ?? ""}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      slim = { ...slim, delivery_areas: kept };
    }
    // MEH-4088: what else a card never reads. The long `description` (a card
    // shows `short_description`; 12 KB of the home page's 142 KB of rows on
    // 09/12), every photo after the third (the large card on a phone turns
    // between them; the rest draw `images[0]`), and the empty fields of each location
    // (all optional in ProducerSchema.locations; nothing compares them to null).
    return dropUnreadCardFields(slim);
  });
}
