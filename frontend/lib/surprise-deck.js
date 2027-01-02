// @ts-check
/**
 * Module:   surprise-deck
 * Purpose:  The cards of «הפתיעו אותי»: every kind of thing the site sells,
 *           turned into one card shape, and dealt in rounds with an end.
 *           A new kind is one more adapter to `DeckItem`, not another swipe.
 * Touches:  GET /search/card-products and the four public offer lists
 *           (lib/whats-on-entries.js).
 * Does NOT: draw or move a card (components/ui/SwipeDeck.jsx), keep what was
 *           liked (lib/liked-cards.js), or order anything.
 * Related:  components/surprise/SurpriseDeck.jsx.
 * History:  02/01/2027 (creation; plan approved by Sapir the same day).
 *
 * @typedef {object} DeckItem
 * @property {string} key        unique across kinds: «product-<id>», «rescue-<id>»
 * @property {"product" | "event" | "experience" | "groupBuy" | "rescue"} type
 * @property {string} title
 * @property {string} href       where it is bought or joined: a page of this site
 * @property {string | null} image
 * @property {string | null} who  the business, when the title is not its name
 * @property {string | null} city
 * @property {string} business   what the per-business cap counts
 * @property {Date | null} [endsAt] after it the card is worth nothing
 * @property {any} [product]     a product's own price fields (ProductPrice)
 * @property {any} [entry]       an offer's row (useOfferWords)
 */
import api from "@/lib/api";
import { CardProductsSchema } from "@/lib/api-responses";
import { sameTown } from "@/lib/city-key";
import { producerPath } from "@/lib/producer-path";
import { loadSource, WHATS_ON_SOURCES } from "@/lib/whats-on-entries";

/** Short enough to finish, and about what one town has (Sapir's plan, 02/01/2027). */
export const ROUND_SIZE = 12;
/** So one business with a long menu does not fill a round. */
const PER_BUSINESS = 2;
/** Fewer than this in a town: the whole country is offered first. */
export const FEW_CARDS = 5;
/** Offers end, so they come in among the products, never all at once. */
const OFFERS_PER_ROUND = 4;
const OFFER_EVERY = 3;

/** @param {any} row one business of GET /search/card-products @returns {DeckItem[]} */
function productItems(row) {
  const href = producerPath({ id: row.producer_id, slug: row.producer_slug });
  if (!href) return [];
  return row.products
    // A drink is not offered to someone who did not ask for one.
    .filter((/** @type {any} */ product) => !product.contains_alcohol)
    .map((/** @type {any} */ product) => ({
      key: `product-${product.id}`,
      type: "product",
      title: product.name,
      href,
      image: product.image_url,
      who: row.producer_name,
      city: row.producer_city ?? null,
      business: String(row.producer_id),
      product,
    }));
}

/** @param {any} entry a row of lib/whats-on-entries.js @returns {DeckItem} */
function offerItem(entry) {
  const { key, type, title, href, image, who, city, endsAt } = entry;
  // A bag's row is titled with its business, which is who sells it too.
  return { key, type, title, href, image, who, city, endsAt, business: who ?? title, entry };
}

/** Random order that leaves the list it was given alone (Fisher–Yates).
 * @template T @param {T[]} list @param {() => number} [random] @returns {T[]} */
function shuffled(list, random = Math.random) {
  const out = [...list];
  for (let last = out.length - 1; last > 0; last -= 1) {
    const pick = Math.floor(random() * (last + 1));
    [out[last], out[pick]] = [out[pick], out[last]];
  }
  return out;
}

/**
 * Everything there is to swipe, shuffled. A list of offers that did not load is
 * left out; the products are most of the deck, so their failure is the deck's.
 * @param {string | null} city only what can be had there
 * @returns {Promise<DeckItem[]>}
 */
export async function readDeck(city) {
  const sources = WHATS_ON_SOURCES.filter((source) => source.enabled());
  const [products, ...offers] = await Promise.all([
    api.get("/search/card-products", city ? { params: { city } } : undefined),
    ...sources.map((source) => loadSource(source)),
  ]);
  const rows = CardProductsSchema.parse(products.data);
  const now = Date.now();
  const open = offers
    .flatMap((list) => list ?? [])
    .filter((entry) => !entry.full && (!entry.endsAt || entry.endsAt.getTime() > now))
    .filter((entry) => !city || (entry.city && sameTown(entry.city, city)))
    .map((entry) => offerItem(entry));
  return shuffled([...rows.flatMap((row) => productItems(row)), ...open]);
}

/** @param {DeckItem[]} items @param {number} max @param {Map<string, number>} taken */
function takeCapped(items, max, taken) {
  /** @type {DeckItem[]} */
  const out = [];
  for (const item of items) {
    if (out.length >= max) break;
    const count = taken.get(item.business) ?? 0;
    if (count >= PER_BUSINESS) continue;
    taken.set(item.business, count + 1);
    out.push(item);
  }
  return out;
}

/** What she has not seen first, and in each part the one that ends first.
 * @param {DeckItem[]} offers @param {ReadonlySet<string>} seen */
function endingFirst(offers, seen) {
  const end = (/** @type {DeckItem} */ item) => item.endsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return [...offers].sort((one, other) => Number(seen.has(one.key)) - Number(seen.has(other.key)) || end(one) - end(other));
}

/**
 * One round: what was not seen on this visit first, then what was passed over.
 * What she liked is in her list already and does not come back.
 * A surprise is what she does not know yet, so a business she opened lately
 * (`known`) waits behind the others; and the offer that ends first comes first.
 * @param {DeckItem[]} pool
 * @param {{ seen: ReadonlySet<string>, liked: ReadonlySet<string>, known?: ReadonlySet<string> }} already
 * @returns {DeckItem[]}
 */
export function dealRound(pool, { seen, liked, known = new Set() }) {
  const left = pool.filter((item) => !liked.has(item.key));
  const later = (/** @type {DeckItem} */ item) => (seen.has(item.key) ? 2 : 0) + (known.has(item.business) ? 1 : 0);
  const ordered = [...left].sort((one, other) => later(one) - later(other));
  /** @type {Map<string, number>} */
  const taken = new Map();
  const offers = takeCapped(endingFirst(ordered.filter((item) => item.type !== "product"), seen), OFFERS_PER_ROUND, taken);
  const round = takeCapped(ordered.filter((item) => item.type === "product"), ROUND_SIZE - offers.length, taken);
  for (const [index, offer] of offers.entries()) round.splice(1 + index * OFFER_EVERY, 0, offer);
  return round;
}
