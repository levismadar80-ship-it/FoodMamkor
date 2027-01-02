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
 * @property {string | null} [sellerId] the business's id, for «התאמה אישית»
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
      sellerId: String(row.producer_id),
      product,
    }));
}

/** @param {any} entry a row of lib/whats-on-entries.js @returns {DeckItem} */
function offerItem(entry) {
  const { key, type, title, href, image, who, city, endsAt } = entry;
  // A bag's row is titled with its business, which is who sells it too.
  return { key, type, title, href, image, who, city, endsAt, business: who ?? title, sellerId: String(entry.sellerId ?? entry.seedId), entry };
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

/** @typedef {{ diet: string, allergens: string[], sellers: ReadonlySet<string> }} Match the answers, and the businesses they fit */

/** Whether the product's owner marked it for the diet she chose.
 * @param {any} product @param {string} diet */
function fitsDiet(product, diet) {
  if (!diet) return true;
  if (diet === "vegetarian") return product.is_vegetarian || product.is_vegan;
  return product[`is_${diet}`] === true;
}

/** How near a card is to the answers of «התאמה אישית»: 0 its owner declares the
 * product itself fits all of them, 1 its business has one that does, 2 neither,
 * 3 the product declares an allergen she named. It only orders: nothing is
 * hidden, and no card says it is safe (an empty list is «לא ציין»).
 * @param {DeckItem} item @param {Match | null} match */
function matchRank(item, match) {
  if (!match) return 0;
  const { product, sellerId } = item;
  const declared = [...(product?.allergens ?? []), ...(product?.may_contain ?? [])];
  if (match.allergens.some((code) => declared.includes(code))) return 3;
  if (!sellerId || !match.sellers.has(sellerId)) return 2;
  const told = match.allergens.length === 0 || Boolean(product?.no_allergens || product?.allergens);
  return product && told && fitsDiet(product, match.diet) ? 0 : 1;
}

/** When a card's offer ends; the rest never do. @param {DeckItem} item */
const endOf = (item) => item.endsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;

/**
 * One round: what was not seen on this visit first, then what was passed over.
 * What she liked is in her list already and does not come back.
 * A surprise is what she does not know yet, so a business she opened lately
 * (`known`) waits behind the others; and the offer that ends first comes first.
 * With answers of «התאמה אישית», what fits them comes first among the cards
 * she has not seen, so a round never goes back to the same few.
 * @param {DeckItem[]} pool
 * @param {{ seen: ReadonlySet<string>, liked: ReadonlySet<string>, known?: ReadonlySet<string>, match?: Match | null }} already
 * @returns {DeckItem[]}
 */
export function dealRound(pool, { seen, liked, known = new Set(), match = null }) {
  const left = pool.filter((item) => !liked.has(item.key));
  const rank = (/** @type {DeckItem} */ item) => [Number(seen.has(item.key)), matchRank(item, match), Number(known.has(item.business)), endOf(item)];
  const ordered = left.map((item) => ({ item, rank: rank(item) }))
    .sort((one, other) => {
      const at = one.rank.findIndex((value, index) => value !== other.rank[index]);
      return at === -1 ? 0 : one.rank[at] - other.rank[at];
    })
    .map(({ item }) => item);
  /** @type {Map<string, number>} */
  const taken = new Map();
  const offers = takeCapped(ordered.filter((item) => item.type !== "product"), OFFERS_PER_ROUND, taken);
  const round = takeCapped(ordered.filter((item) => item.type === "product"), ROUND_SIZE - offers.length, taken);
  for (const [index, offer] of offers.entries()) round.splice(1 + index * OFFER_EVERY, 0, offer);
  return round;
}
