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
 * @property {string | null} [sellerId] the business's id, for «התאמה אישית»; null = an organizer with no business here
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
  const sellerId = entry.sellerId ? String(entry.sellerId) : null;
  // The same id as on its products, so the cap and «opened lately» see one
  // business. An organizer with no business on the site has only a name; a
  // bag's row is titled with its business.
  return { key, type, title, href, image, who, city, endsAt, business: sellerId ?? `name:${who ?? title}`, sellerId, entry };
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
  // Look-only branch, never merged: staging's server does not send the new fields yet.
  const rows = CardProductsSchema.parse(products.data.map((/** @type {any} */ row, /** @type {number} */ shop) => ({
    producer_name: shop % 3 ? `עסק לדוגמה ${shop + 1}` : `מאפיית הבית של משפחה לדוגמה ${shop + 1}`, producer_slug: null, producer_city: shop % 2 ? "חיפה" : "זכרון יעקב", ...row,
    products: row.products.map((/** @type {any} */ product, /** @type {number} */ index) => ({ id: `00000000-0000-4000-8000-${String(shop * 10 + index).padStart(12, "0")}`, is_vegan: shop % 4 === 1, ...product })),
  })));
  const now = Date.now();
  const open = offers
    .flatMap((list) => list ?? [])
    .filter((entry) => !entry.full && (!entry.endsAt || entry.endsAt.getTime() > now))
    .filter((entry) => !city || (entry.city && sameTown(entry.city, city)))
    .map((entry) => offerItem(entry));
  return shuffled([...rows.flatMap((row) => productItems(row)), ...open]);
}

/** @typedef {{ diet: string, allergens: string[], sellers: ReadonlySet<string> }} Match the answers, and the businesses they fit */

/** What a product must not declare for a diet the quiz asks about. A vegan
 * product that declares milk cannot be saved (backend/app/allergens.py). */
const AGAINST_DIET = /** @type {Record<string, string[]>} */ ({ gluten_free: ["gluten"], lactose_free: ["milk"] });

/** The product declares something she answered that she avoids. @param {DeckItem} item @param {Match | null} match */
function clashes({ product }, match) {
  if (!match) return false;
  const declared = new Set([...(product?.allergens ?? []), ...(product?.may_contain ?? [])]);
  return [...match.allergens, ...(AGAINST_DIET[match.diet] ?? [])].some((code) => declared.has(code));
}

/** Whether the product's owner marked it for the diet she chose.
 * @param {any} product @param {string} diet */
function fitsDiet(product, diet) {
  if (!diet) return true;
  if (diet === "vegetarian") return product.is_vegetarian || product.is_vegan;
  return product[`is_${diet}`] === true;
}

/** The card itself answers everything she said: its business does, and for a
 * diet or an allergy its owner declared it of this product. A card that says
 * nothing is no better than the rest. It only orders, and no card says it is safe.
 * @param {DeckItem} item @param {Match | null} match */
function fitsAnswers({ product, sellerId }, match) {
  if (!match || !sellerId || !match.sellers.has(sellerId)) return false;
  if (!product) return !match.diet && match.allergens.length === 0;
  const told = match.allergens.length === 0 || Boolean(product.no_allergens || product.allergens);
  return told && fitsDiet(product, match.diet);
}

/** When a card's offer ends; the rest never do. @param {DeckItem} item */
const endOf = (item) => item.endsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;

/** The round's cards out of a list in its order: two of a business, four offers.
 * @param {DeckItem[]} ordered @returns {DeckItem[]} */
function take(ordered) {
  /** @type {Map<string, number>} */
  const ofBusiness = new Map();
  /** @type {DeckItem[]} */
  const out = [];
  let offers = 0;
  for (const item of ordered) {
    if (out.length >= ROUND_SIZE) break;
    const count = ofBusiness.get(item.business) ?? 0;
    const isOffer = item.type !== "product";
    if (count >= PER_BUSINESS || (isOffer && offers >= OFFERS_PER_ROUND)) continue;
    ofBusiness.set(item.business, count + 1);
    if (isOffer) offers += 1;
    out.push(item);
  }
  return out;
}

/**
 * One round: what was not seen on this visit first, then what was passed over.
 * What she liked is in her list already and does not come back, and an offer
 * that ended since the lists were read is left out.
 * A surprise is what she does not know yet, so a business she opened lately
 * (`known`) waits behind the others; and the offer that ends first comes first.
 * With answers of «התאמה אישית», what fits them comes first among the cards
 * she has not seen, and what declares something she avoids is last of all.
 * @param {DeckItem[]} pool
 * @param {{ seen: ReadonlySet<string>, liked: ReadonlySet<string>, known?: ReadonlySet<string>, match?: Match | null, now?: number }} already
 * @returns {DeckItem[]}
 */
export function dealRound(pool, { seen, liked, known = new Set(), match = null, now = Date.now() }) {
  const rank = (/** @type {DeckItem} */ item) => [clashes(item, match), seen.has(item.key), !fitsAnswers(item, match), known.has(item.business), item.type === "product", endOf(item)].map(Number);
  const ordered = pool
    .filter((item) => !liked.has(item.key) && endOf(item) > now)
    .map((item) => ({ item, rank: rank(item) }))
    .sort((one, other) => {
      const at = one.rank.findIndex((value, index) => value !== other.rank[index]);
      return at === -1 ? 0 : one.rank[at] - other.rank[at];
    })
    .map(({ item }) => item);
  const taken = take(ordered);
  // What she avoids stays last also after the offers went in among the products.
  const avoided = taken.filter((item) => clashes(item, match));
  const rest = taken.filter((item) => !clashes(item, match));
  const round = rest.filter((item) => item.type === "product");
  const offers = rest.filter((item) => item.type !== "product");
  for (const [index, offer] of offers.entries()) round.splice(1 + index * OFFER_EVERY, 0, offer);
  return [...round, ...avoided];
}
