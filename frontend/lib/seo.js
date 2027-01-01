// @ts-check
/**
 * Shared SEO helpers for producer pages (both /producer/[id] and /[slug]).
 *
 * Why this file exists:
 *   Before MEH-9, both routes duplicated generateMetadata + JSON-LD logic.
 *   Any SEO tweak that only updated one route silently drifted — exactly
 *   the pattern CLAUDE.md's Known Bug Patterns calls out ("fix one place,
 *   forget the sibling"). Consolidating here means one source of truth.
 *
 * All helpers are pure — no React, no side effects — so they can be unit
 * tested without a DOM.
 */

// MEH-454 Phase 3: SITE_URL helper centralized in lib/env.js (Zod-validated
// at build time). Re-exported here so existing consumers of @/lib/seo keep
// working unchanged.
import { isOnVacation, isOpeningSoon, visitsByArrangement } from "./availability.js";
import { closedDates } from "./extra-hours.js";
import { SITE_URL } from "./env";
import { producerPath } from "./producer-path";
import {
  FOUNDERS,
  BRAND_NAME,
  BRAND_NAME_LATIN,
  BRAND_SAME_AS,
  CANONICAL_SENTENCE,
  SITE_DESCRIPTION,
  brandNameFor,
} from "./constants";
import { createTranslator } from "next-intl";
import { MESSAGES } from "../i18n/messages";
import { knownLocale, languageOf, LOCALES } from "../i18n/languages";
import { parseHours, resolveStoreHours } from "./hours";
import { primaryPoint } from "./producer-points.js";
import { instagramUrl } from "./social-links";
import { isMehamakorLink } from "./own-page-link"; // MEH-4147
// MEH-3160: the Israel calendar date has one owner (israel-clock-guard).
import { israelToday } from "./israel-date";
import { PAYMENT_METHODS } from "./payment-info";
// Review #3726: deadlines are naive UTC — parse as UTC, never as local time.
import { parseNaiveUtc } from "./dates";
import { israelDay } from "./order-basics";
import { groupBuyJoinState } from "./group-buy-join";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { toE164Phone } from "./utils";
import { runningSale, sizeAgorotNow, variantsOf } from "@/lib/product-variants";  // MEH-3617
import { agorotToShekels } from "./money";
import { MARKET, MARKET_TIME_ZONE } from "@/lib/site-region";  // MEH-4444
import { dateTimeFormat } from "@/lib/intl-cache";
import { categoryHref } from "./region-pages"; // MEH-4605
import { formatDate } from "./format-date"; // MEH-4605
import { formatTimeRange } from "./time-range"; // MEH-4605
import { optimizeCloudinary, r2OgUrl } from "./cloudinary"; // MEH-4190: JSON-LD images and og:image from the R2 copies
import { cityLabelFor } from "@/lib/city-label-server";
export { SITE_URL };

// HOT-006 (MEH-778): JSON-LD must declare the page's actual locale instead of
// always claiming Hebrew. `inLanguage` uses hyphenated BCP-47 (schema.org
// convention) — mirrors lib/i18n-seo.js OG_LOCALE (underscore form) and
// format-date.js LOCALE_TAG. The country crumb is
// seo.producer.country (MEH-2774). Producer name/description and DB category
// names are user content with no message-key translation, so they stay as-is
// (locale-invariant), per the issue's "name/address unchanged" rule.
// MEH-2774: the producer title/description templates and the country crumb
// live in messages/{he,en}.json under seo.producer. An unknown locale reads
// Hebrew (the default locale), never a raw key.
// Server-only module (no client component imports lib/seo — guarded by
// SeoServerOnly.test.js), so the two message files never reach a browser
// bundle. One translator per locale.
const SEO_T = {};
function producerSeoT(locale) {
  const loc = knownLocale(locale);
  SEO_T[loc] ??= createTranslator({ locale: loc, messages: MESSAGES[loc], namespace: "seo.producer" });
  return SEO_T[loc];
}
const countryLabel = (locale) => producerSeoT(locale)("country");
// MEH-3076: the business's first category in the page's language, for the
// <title> and meta description (category_names.<slug>; the DB name when the
// slug has no entry). The DB category names now DO have message keys, so the
// HOT-006 note above no longer holds for them. JSON-LD keeps the DB name in
// its own fields; its `name` follows buildTitle like the page title does.
function localCategory(producer, locale) {
  const first = producer?.categories?.[0];
  const name = first?.name || "";
  const names = MESSAGES[knownLocale(locale)].category_names ?? {};
  return first?.slug && Object.hasOwn(names, first.slug) ? names[first.slug] : name;
}
const brandFor = brandNameFor;

// MEH-3035: English names for schema.org paymentAccepted (a language-neutral
// structured field). Keys = lib/payment-info.js PAYMENT_METHODS.
const PAYMENT_ACCEPTED_NAME = {
  bit: "Bit",
  paybox: "PayBox",
  bank_transfer: "Bank Transfer",
  cash: "Cash",
  credit_card: "Credit Card",
};

/**
 * MEH-1069: single owner of JSON-LD serialization for every
 * `<script type="application/ld+json">` injection site (7 sites, all routed
 * through here — do NOT call raw JSON.stringify inside a script tag; that is
 * the `</script>` breakout the auto-review flagged on #1545, and a second
 * escaper would recreate the two-mechanism drift MEH-271 warns against).
 *
 * Escapes the three HTML-significant characters to their `\uXXXX` JSON string
 * escapes. `<` for `<` is the load-bearing one: it stops a `</script>`
 * inside any user-derived string (producer name, event title, review body)
 * from closing the tag early and injecting markup. `>` and `&` are escaped
 * too as defense-in-depth (breaks `]]>`, HTML entities). All three outputs
 * are valid JSON — a spec-compliant JSON parser decodes them back to `< > &`,
 * so the rendered schema.org data is byte-identical; only the wire bytes
 * change.
 *
 * NOTE: the source strings MUST be the 6-char sequences "\\u003c" etc. — a
 * bare "<" in JS source is the literal char `<` (a no-op). Verified by
 * the '</script>' breakout unit test.
 *
 * @param {unknown} obj the JSON-LD object (or @graph wrapper) to serialize
 * @returns {string} HTML-safe JSON string for dangerouslySetInnerHTML
 */
export function serializeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/**
 * Build the <title> per the MEH-9 spec:
 *   [name] — [category] ב[city] | מהמקור
 *
 * With graceful fallbacks when category or city is missing.
 */
export function buildTitle(producer, locale = "he") {
  if (!producer?.name) return brandFor(locale);

  const category = localCategory(producer, locale);
  const city = cityLabelFor(locale, producer.city) || "";
  const shape = category && city ? "full" : city ? "city" : category ? "category" : "name";
  return producerSeoT(locale)(`title_${shape}`, { name: producer.name, category, city, brand: brandFor(locale) });
}

/**
 * MEH-3177: buildTitle without the trailing « | brand» — for pages whose
 * layout `title.template` adds the brand (MEH-2853: one title pattern).
 * Keeps the category + city that local searches match on.
 */
export function buildTitleNoBrand(producer, locale = "he") {
  const full = buildTitle(producer, locale);
  const suffix = ` | ${brandFor(locale)}`;
  return full.endsWith(suffix) ? full.slice(0, -suffix.length) : full;
}

const DESCRIPTION_MAX = 160;
// MEH-4459: list bullets and emoji that owners type into their text. They
// reached the meta description as-is (Bing's site scan, 08/12).
// Every pattern here is a single class or a fixed run, so none can backtrack
// (sonarjs/super-linear-regex); the edges are trimmed by a loop instead.
const BULLET_RE = /[\u2022\u25AA\u25CF\u25E6]/gu; // • ▪ ● ◦ as escapes (emoji lock)
const EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;
const EDGE_CHARS = new Set([" ", ",", ";", ":", "—", "–", "-"]);

function trimEdges(text, chars, { start: fromStart = true } = {}) {
  let start = 0;
  let end = text.length;
  while (fromStart && start < end && chars.has(text[start])) start++;
  while (end > start && chars.has(text[end - 1])) end--;
  return text.slice(start, end);
}

// A comma or dash left hanging at the end is not a sentence end.
const HANGING = new Set([" ", "\n", "\t", "\u00A0", ",", ";", "\u2013", "\u2014", "-"]);
// A mark inside a closing quote («טרי.») is a sentence end.
const CLOSERS = new Set(['"', "'", "»", "”", ")", "\u200F"]);

/**
 * Two texts an owner wrote separately, read as two sentences: a full stop
 * between them unless the first already ends in one.
 * @param {(string | null | undefined)[]} parts
 */
export function joinSentences(parts) {
  return parts
    .map((s) => s?.trim())
    .filter(Boolean)
    .reduce((out, s) => {
      if (!out) return s;
      const head = trimEdges(out, HANGING, { start: false });
      const ended = /[.!?…:]$/.test(trimEdges(head, CLOSERS, { start: false }));
      return `${head}${ended ? "" : "."} ${s}`;
    }, "");
}

/**
 * MEH-4459: owner text as one meta-description line. Whitespace and line
 * breaks collapse, a bullet list becomes a comma list, emoji go, and a text
 * over `max` is cut at the last word that fits. Only text with no space in
 * its last 40% (a long URL) is cut inside a word.
 */
export function clampDescription(text, max = DESCRIPTION_MAX) {
  const flat = String(text ?? "")
    .replace(EMOJI_RE, "")
    .replace(BULLET_RE, ",")
    .replace(/\s+/g, " ")
    .replace(/ ?, ?/g, ", ")
    .replace(/([:;—–-]), /g, "$1 ");
  const flatTrimmed = trimEdges(flat, new Set([" ", ","]));
  if (flatTrimmed.length <= max) return flatTrimmed;
  const room = flatTrimmed.slice(0, max - 3);
  const lastSpace = room.lastIndexOf(" ");
  const cut = lastSpace > max * 0.6 ? room.slice(0, lastSpace) : room;
  return trimEdges(cut, EDGE_CHARS, { start: false }) + "...";
}

// MEH-4459: the product names, signature first, for a business with no text
// of its own. Its generated sentence alone was ~45 characters.
function productNames(producer) {
  const products = Array.isArray(producer?.products) ? producer.products : [];
  const top = producer?.top_product_id;
  const ordered = top != null ? [...products].sort((a, b) => Number(String(b.id) === String(top)) - Number(String(a.id) === String(top))) : products;
  return [...new Set(ordered.map((p) => p?.name?.trim()).filter(Boolean))];
}

/**
 * Build the meta description: «tagline — description» (either alone when the
 * other is empty), cut to 160 chars on a word — Google's rough display limit —
 * over a generated fallback, followed by the product names when there are any.
 */
export function buildDescription(producer, locale = "he") {
  if (!producer) return "";
  // MEH-2474: the card tagline is the owner's own one-line summary — it leads
  // when present, joined to the description (audit MEH-2470 finding 11).
  const tagline = producer.short_description?.trim() || "";
  const text = joinSentences([tagline, producer.description]);
  const own = clampDescription(text);
  if (own) return own;
  const category = localCategory(producer, locale);
  const city = cityLabelFor(locale, producer.city) || "";
  const shape = category && city ? "full" : city ? "city" : category ? "category" : "name";
  const fallback = producerSeoT(locale)(`description_${shape}`, { name: producer.name, category, city });
  const names = productNames(producer);
  return names.length ? clampDescription(`${fallback}: ${names.join(", ")}`) : fallback;
}

/**
 * The og:image of a stored photo: our 1200x630 JPEG copy in R2 (MEH-4190), or,
 * for a Cloudinary URL with no copy (another cloud, a transformed or
 * unversioned URL), the Cloudinary 1200x630 crop as before.
 * A new photo of a business has the same copy beside it (MEH-4225).
 * Passes through other URLs untouched.
 */
export function ogImage(url) {
  if (!url || typeof url !== "string") return null;
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return url;
  }
  // MEH-3419: the host itself, not a substring anywhere in the URL.
  if (host !== "res.cloudinary.com") return r2OgUrl(url) ?? url;
  return r2OgUrl(url) ?? url.replace("/upload/", "/upload/w_1200,h_630,c_fill,f_auto,q_auto/");
}

/**
 * MEH-3329: the branded link-preview card of a business page, or null when it
 * has no slug (the route is keyed by slug). `v` = updated_at in epoch seconds,
 * so an edited page gets a new URL and Facebook/WhatsApp caches cannot keep
 * the old card.
 */
export function producerOgCardUrl(producer) {
  if (!producer?.slug) return null;
  const ts = Date.parse(producer.updated_at || "");
  const v = Number.isFinite(ts) ? `?v=${Math.floor(ts / 1000)}` : "";
  return `/og/business/${encodeURIComponent(producer.slug)}.png${v}`;
}

/**
 * Canonical page URL. Prefers slug (SEO-friendly) over numeric id.
 */
export function buildPageUrl(producer) {
  if (!producer) return SITE_URL;
  return `${SITE_URL}${producerPath(producer)}`;
}

// MEH-452: day-axis mapping for openingHoursSpecification. DAY_FULL holds the
// schema.org canonical dayOfWeek values.
//
// MEH-1870: the parsing itself is NO LONGER copied here. It used to be, with
// the stated reason that the parser lived in the client component
// OpeningHours.jsx (deleted in MEH-2810) — but MEH-826 had already extracted it to lib/hours.js,
// which is pure (no React, no next-intl), so the reason was stale and what
// remained was two owners of one grammar. Extending the grammar for split
// hours would have silently dropped every split day from the JSON-LD, because
// this copy's anchored regex rejects the second range and `continue`s past the
// whole entry. One owner now: lib/hours.js::parseHours.
const DAY_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/**
 * MEH-452 Gap 1: parse the producer.opening_hours string into a schema.org
 * openingHoursSpecification array. Input format:
 *   "Sun-Thu 09:00-18:00, Fri 09:00-14:00"
 * Returns one entry per day that has hours (in Sun→Sat order), or null when
 * the input is empty/unparseable — the caller omits the field entirely
 * rather than emitting an empty array.
 */
function parseOpeningHoursSpec(raw) {
  if (typeof raw !== "string") return null;
  const map = parseHours(raw); // dayIndex → [{ open, close }, …]
  if (!map) return null;

  const spec = [];
  for (let i = 0; i < 7; i++) {
    // MEH-1870: a day can carry several ranges. schema.org models that as
    // several OpeningHoursSpecification entries sharing one dayOfWeek — there
    // is no "two windows in one entry" form — so a lunch break emits two.
    for (const range of map[i] ?? []) {
      // «00:00-00:00» is how Google writes a closed day, the opposite of what
      // an owner who typed it meant.
      if (range.open === range.close) continue;
      spec.push({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: DAY_FULL[i],
        opens: range.open,
        closes: range.close,
      });
    }
  }
  return spec.length > 0 ? spec : null;
}

/**
 * MEH-4821: the days the weekly hours do not hold, in the form Google reads as
 * closed (00:00-00:00 with dates). Null = state no hours at all: the business
 * has not opened yet, or is on a break with no return date.
 * @param {any} producer @param {Date} now
 */
function closuresForGoogle(producer, now) {
  const today = israelToday(now);
  const away = isOnVacation(producer);
  const back = producer.vacation_until; // guard-ok: the date itself, asked only while away
  if (isOpeningSoon(producer, today) || (away && !back)) return null;
  const closed = (/** @type {string} */ from, /** @type {string} */ through) => ({
    "@type": "OpeningHoursSpecification",
    opens: "00:00",
    closes: "00:00",
    validFrom: from,
    validThrough: through,
  });
  const vacation = away ? [closed(today, back)] : [];
  return [...vacation, ...closedDates(producer, now).map((day) => closed(day, day))];
}

/**
 * MEH-1062: shared BreadcrumbList builder — the single owner of the
 * schema.org/BreadcrumbList shape across producer (buildJsonLd), event
 * (buildEventJsonLd), and recipe (buildRecipeBreadcrumbJsonLd) pages.
 * Extracted verbatim from buildJsonLd's inline construction (MEH-172) so the
 * existing producer JSON-LD output stays byte-identical (same keys, same
 * order). One owner per MEH-271 — do NOT inline a second breadcrumb literal.
 *
 * @param {{name: string, item: string}[]} crumbs ordered trail, no gaps
 * @param {string} id the "@id" value (e.g. `${url}#breadcrumb`)
 */
function buildBreadcrumbList(crumbs, id) {
  return {
    "@type": "BreadcrumbList",
    "@id": id,
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.item,
    })),
  };
}

/**
 * Build schema.org JSON-LD for a producer detail page. Returns a single
 * object with a `@graph` array that Google's parser splits into five
 * entities — FoodEstablishment, BreadcrumbList, WebPage, WebSite, and
 * Organization — from one <script type="application/ld+json"> tag.
 *
 * MEH-9  — baseline LocalBusiness + aggregateRating + priceRange + images.
 * MEH-172 — switch to FoodEstablishment subtype (still a LocalBusiness,
 *           tells Google the page is about food), add BreadcrumbList
 *           (ישראל → קטגוריה → עיר → שם), and a minimal WebPage wrapper.
 * MEH-452 — AEO enhancements: openingHoursSpecification + servesCuisine on
 *           the FoodEstablishment, plus WebSite + Organization graph nodes
 *           (closes the dangling WebPage.isPartOf → #website reference).
 */
// Google asks that structured data reflect what is VISIBLE on the page, so
// the cap exists to keep a very long catalogue from bloating the document,
// not to hide anything: 30 is the ticket's number.
const OFFER_CATALOG_MAX = 30;

/**
 * An absolute https URL, or null. Product images are Cloudinary URLs and are
 * already absolute, but the column is free text (`image_url`, models.py:1077),
 * so a relative path would emit a `Product.image` no consumer can resolve.
 * Same http(s)-protocol test the `sameAs` block uses, for the same reason
 * (HOT-017 / MEH-782): `startsWith("http")` also accepts "httpfoo.co.il".
 */
function absoluteUrl(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/")) return `${SITE_URL}${value}`;
  return null;
}

/**
 * MEH-4190 (14/12): an image URL for structured data. A Cloudinary upload
 * becomes our R2 copy (WebP, at most 1200 wide), which Google reads like any
 * image: the stored URL is the full original, and every crawler fetch of it
 * spent Cloudinary free-plan credits. Anything else passes through as
 * absoluteUrl does. Not for og:image, whose readers (WhatsApp, Facebook) are
 * not all known to take WebP.
 */
export function structuredImageUrl(raw) {
  const url = absoluteUrl(raw);
  return url ? optimizeCloudinary(url) : null;
}

/**
 * MEH-2789: the business's products, in the same set and the same order the
 * page renders them.
 *
 * ORDER, and why it is not simply `producer.products`: the detail page hoists
 * the signature product to the front and dedupes it out of the grid
 * (`ProducerSections.jsx:226-248` — `signatureProduct`, then `gridProducts`,
 * combined as `sheetProducts`). This mirrors that derivation, including the
 * `top_product_id != null` gate that MEH-2137 chunk 3 put in front of the
 * name fallback — an `||` chain there features a surviving namesake when the
 * referenced product has been deleted, which is the wrong-row bug that
 * ordering exists to kill. Reproduced here so the catalogue cannot disagree
 * with the page about which product comes first.
 *
 * SET: every row in `producer.products`. There is no per-product visibility
 * flag to honour — see the note in the ticket; `Product` (models.py:1050) has
 * no hidden/active column and `ProductOut` (schemas.py:1784) exposes none, so
 * the page renders every row the API returns and so does this.
 */
function buildOfferCatalog(producer, locale = "he") {
  const products = Array.isArray(producer?.products) ? producer.products : [];
  if (products.length === 0) return null;

  const signature =
    producer.top_product_id != null
      ? products.find((p) => p.id === producer.top_product_id) || null
      : producer.top_product_name
        ? products.find((p) => p.name?.trim() === producer.top_product_name.trim()) || null
        : null;
  const ordered = signature
    ? [signature, ...products.filter((p) => p.id !== signature.id)]
    : products;

  const itemListElement = ordered
    .filter((p) => p?.name?.trim())
    // MEH-3617: a product with sizes or flavours is one Offer per variant,
    // each named «{product} · {variant}» at its own price. The cap counts
    // offers, so it is taken after the variants are spread.
    .flatMap((p) => (variantsOf(p).length ? variantsOf(p).map((v) => variantOffer(p, v)) : [productOffer(p)]))
    // MEH-3973: an Offer with no price is an incomplete Offer to a parser
    // («מחיר בפנייה» products). List the Product itself instead — schema.org
    // allows a Product in an OfferCatalog — so no price is ever implied.
    // An Offer that says something besides a price (a variant's OutOfStock)
    // stays an Offer.
    .map((offer) => (offer.priceSpecification || offer.availability ? offer : offer.itemOffered))
    .slice(0, OFFER_CATALOG_MAX);

  if (itemListElement.length === 0) return null;
  return {
    // The catalogue's name is reader-facing copy, so it lives in
    // messages/{he,en}.json under `seo.producer`, beside the country crumb
    // (MEH-2774) — the same translator this file already uses. A literal here
    // would be a new Hebrew string in code, which HebrewLiteralRatchet
    // (MEH-1687 phase 7) reds for lib/seo.js at an allowance of 0.
    "@type": "OfferCatalog",
    name: producerSeoT(locale)("offer_catalog_name"),
    itemListElement,
  };
}

/** One exact price as a PriceSpecification. @param {number} agorot */
function exactPrice(agorot) {
  const price = String(agorotToShekels(agorot));
  return { "@type": "PriceSpecification", minPrice: price, maxPrice: price, priceCurrency: MARKET.currency };
}

/**
 * MEH-3617: one variant as an Offer. Its own price, or the product's.
 * @param {any} p
 * @param {{ id?: string, name: string, price_agorot?: number | null, in_stock?: boolean }} v
 */
function variantOffer(p, v) {
  const offer = productOffer({ ...p, name: `${p.name.trim()} · ${v.name}` });
  const agorot = sizeAgorotNow(p, v, new Date());
  if (agorot !== null) offer.priceSpecification = exactPrice(agorot);
  if (v.in_stock === false) offer.availability = "https://schema.org/OutOfStock";
  return offer;
}

/** @param {any} p */
function productOffer(p) {
  const item = { "@type": "Product", name: p.name.trim() };
  if (p.description?.trim()) item.description = p.description.trim();
  const image = structuredImageUrl(p.image_url);
  if (image) item.image = image;

  const offer = { "@type": "Offer", itemOffered: item };
  // Only a NUMERIC price becomes a priceSpecification. `price_range` is a
  // free-text DB label (models.py:1076, LEGACY) — "20-30 ₪", "משתנה" —
  // and putting it in minPrice would emit a price that is not a number.
  // maxPrice falls back to minPrice so a single-price product still
  // yields a well-formed specification rather than a half-open range.
  const minPrice = toPrice(p.price_min);
  if (minPrice != null) {
    offer.priceSpecification = {
      "@type": "PriceSpecification",
      minPrice,
      maxPrice: toPrice(p.price_max) ?? minPrice,
      priceCurrency: MARKET.currency,
    };
  }
  const sale = runningSale(p, new Date());
  if (sale) {
    // MEH-4821: what the page asks now, and the day it stops being the price.
    offer.priceSpecification = exactPrice(sale.price_agorot);
    offer.priceValidUntil = israelDay(sale.ends_at);
  }
  if (p.sold_out) offer.availability = "https://schema.org/OutOfStock";
  // The season she set: a product not on sale yet, or on sale until a day.
  if (p.available_from) offer.availabilityStarts = p.available_from;
  if (p.available_until) offer.availabilityEnds = p.available_until;
  return offer;
}

/** MEH-3348: where a delivering business delivers — "Israel" when nationwide,
 *  else the distinct cities of its delivery_areas rows, else null. */
function deliveryAreaServed(producer) {
  if (producer.delivery_nationwide) return "Israel";
  const cities = [
    ...new Set((producer.delivery_areas || []).map((da) => da.city).filter(Boolean)),
  ];
  return cities.length > 0 ? cities : null;
}

/**
 * MEH-3348: capacity facts for an Event from the two numbers the API already
 * returns. `spots_left` null = no cap, so nothing is claimed. A cancelled
 * event claims no availability either.
 * @param {{ event_date?: string | null, is_recurring?: boolean, by_arrangement?: boolean, sessions?: any[], max_participants?: number | null, spots_left?: number | null, is_active?: boolean, signup_closed?: boolean }} item
 */
function eventCapacity(item) {
  const out = { availability: undefined, max: undefined, remaining: undefined };
  const max = Number(item.max_participants);
  if (Number.isInteger(max) && max > 0) out.max = max;
  const left = item.spots_left;
  // MEH-3180: signup_closed = no sign-up now, so the places left are not on offer.
  // MEH-4821: nor once its day has passed.
  const hasOneDay = !item.is_recurring && !item.by_arrangement && !item.sessions?.length; // guard-ok: a workshop's own field
  const over = hasOneDay && Boolean(item.event_date) && item.event_date.slice(0, 10) < israelToday(new Date());
  if (typeof left === "number" && left >= 0 && item.is_active !== false && !item.signup_closed && !over) {
    out.remaining = left;
    out.availability = left === 0 ? "https://schema.org/SoldOut" : "https://schema.org/InStock";
  }
  return out;
}

/** Writes eventCapacity() onto an Event node and its Offer. */
function applyEventCapacity(ev, item) {
  const cap = eventCapacity(item);
  if (cap.max !== undefined) ev.maximumAttendeeCapacity = cap.max;
  if (cap.remaining !== undefined) ev.remainingAttendeeCapacity = cap.remaining;
  if (cap.availability && ev.offers) ev.offers.availability = cap.availability;
}

/**
 * MEH-3953: the business's own events and experiences, as `event` references
 * on its FoodEstablishment node. Each item already has its own page with a
 * full Event node under the same `@id` (buildEventJsonLd / buildExperienceJsonLd),
 * so this only says «this business runs these» and points at them: id, name,
 * url, and the date when the listing has one. Cancelled items are left out.
 * Returns [] when there is nothing to link — the caller then emits no `event`.
 *
 * @param {{ events?: any[], experiences?: any[] } | null | undefined} activities
 * @returns {object[]}
 */
export function producerEventRefs(activities) {
  if (!activities) return [];
  const pick = (items, base) =>
    (Array.isArray(items) ? items : [])
      // MEH-3953: same condition as the event / workshop page (date + city),
      // so every @id here resolves to an Event node, never a dangling one.
      .filter((it) => it && it.id && it.title && it.is_active !== false)
      .filter((it) => typeof it.event_date === "string" && ISO_DATE.test(it.event_date))
      .filter((it) => typeof it.city === "string" && it.city.trim())
      // MEH-4020: a by-arrangement workshop's date is a placeholder (often past).
      .filter((it) => !it.by_arrangement)
      .map((it) => {
        const url = `${SITE_URL}/${base}/${it.id}`;
        return {
          "@type": "Event",
          "@id": `${url}#event`,
          name: it.title,
          url,
          startDate: it.event_date.slice(0, 10),
          location: {
            "@type": "Place",
            address: { "@type": "PostalAddress", addressLocality: it.city.trim(), addressCountry: "IL" },
          },
        };
      });
  return [...pick(activities.events, "events"), ...pick(activities.experiences, "experiences")];
}

// MEH-4605: `categoryTotals` — the national business count per category id
// (lib/landing-listing.js categoryTotals), so the category crumb can name the
// category page (/producers/<slug>) when it exists. Left out, the crumb keeps
// the always-200 /producers?category=<id>.
export function buildJsonLd(producer, locale = "he", activities = null, categoryTotals = null) {
  if (!producer) return null;

  const isDeliveryOnly = producer.has_physical_location === false && producer.offers_delivery;
  const pageUrl = buildPageUrl(producer);
  const title = buildTitle(producer, locale);
  const primaryCategory = producer.categories?.[0];
  const category = primaryCategory?.name || "";
  const city = producer.city || "";

  // FoodEstablishment ----------------------------------------------------
  // schema.org/FoodEstablishment is a valid subtype of LocalBusiness, so
  // any consumer that only understood LocalBusiness before still works.
  // The upgrade is purely additive for Google rich results.
  const business = {
    "@type": "FoodEstablishment",
    "@id": `${pageUrl}#business`,
    name: producer.name,
    description: producer.description || "",
    url: pageUrl,
  };

  // MEH-213: delivery-only producers have no physical address — use
  // areaServed instead so Google still understands the service area.
  if (!isDeliveryOnly) {
    business.address = {
      "@type": "PostalAddress",
      addressLocality: city,
      addressCountry: "IL",
    };
  } else if (producer.delivery_nationwide) {
    business.areaServed = "Israel";
  } else {
    // MEH-904: derive areaServed from the delivery_areas relation (the only
    // path the registration writer populates — the flat
    // delivery_cities column is empty for any registration-created producer).
    // REUSES: frontend/components/MapProducerCard.jsx (MEH-902 reads pattern).
    const deliveryCities = [...new Set(
      (producer.delivery_areas || []).map((da) => da.city).filter(Boolean),
    )];
    if (deliveryCities.length > 0) business.areaServed = deliveryCities;
  }
  // MEH-3638: Google requires `address` on a LocalBusiness. A delivery-only
  // business still has a home city (shown on its page), so it gets the city
  // and country — never a street, which it does not publish.
  if (isDeliveryOnly && city) {
    business.address = {
      "@type": "PostalAddress",
      addressLocality: city,
      addressCountry: "IL",
    };
  }
  // MEH-3348: a business WITH a location that also delivers serves more than
  // its own city. Same two sources as the delivery-only arm above; the address
  // stays. Nothing is emitted when it does not deliver.
  if (!isDeliveryOnly && producer.offers_delivery) {
    const served = deliveryAreaServed(producer);
    if (served) business.areaServed = served;
  }

  // MEH-1938 chunk 3: read through producerPoints() instead of Producer.lat/lng
  // directly. Chunk 5a: the SAME rule as the API's own lat/lng — the
  // `is_primary` row or nothing (primaryPoint(); ruling 02/09, STRICT). The
  // `?? geoPoints[0]` that used to sit here was a third answer to "where is
  // the business" — arbitrary DB row order, possibly a pickup — and is gone.
  const geoPoint = isDeliveryOnly ? null : primaryPoint(producer);
  if (geoPoint) {
    business.geo = {
      "@type": "GeoCoordinates",
      latitude: geoPoint.lat,
      longitude: geoPoint.lng,
    };
  }

  if (producer.phone) business.telephone = toE164Phone(producer.phone); // MEH-3638

  // MEH-4147: a «website» that is the business's own Mehamakor page is not
  // another identity of the entity, so it is never emitted as sameAs.
  if (producer.website && !isMehamakorLink(producer.website)) {
    // HOT-017 (MEH-782): the old `startsWith("http")` check let a typo that
    // merely starts with "http" (e.g. "httpfoo.co.il") through verbatim,
    // emitting a non-absolute URL into JSON-LD `sameAs`. Require a real
    // `http(s)://` protocol; a bare domain gets an https:// prefix. Valid URLs
    // pass through byte-for-byte (no URL re-normalization / trailing slash).
    const raw = producer.website.trim();
    if (raw) {
      business.sameAs = [/^https?:\/\//i.test(raw) ? raw : `https://${raw}`];
    }
  }
  // MEH-2474: the owner's social profiles are part of the entity's identity
  // (schema.org sameAs). Instagram is stored as a handle; Facebook and TikTok
  // as a URL, and only an http(s) one is emitted.
  const social = [
    instagramUrl(producer.instagram),
    /^https?:\/\//i.test(producer.facebook?.trim() || "") ? producer.facebook.trim() : null,
    /^https?:\/\//i.test(producer.tiktok || "") ? producer.tiktok : null,
  ].filter(Boolean);
  // Deduped: an owner may enter the same URL as website and Facebook.
  if (social.length) business.sameAs = [...new Set([...(business.sameAs || []), ...social])];
  if (/^\d{4}$/.test(String(producer.established_year ?? ""))) {
    business.foundingDate = String(producer.established_year);
  }

  const images = (producer.images || []).map(structuredImageUrl).filter(Boolean);
  if (images.length > 0) business.image = images;
  if (producer.price_range) business.priceRange = producer.price_range;
  // MEH-3035: schema.org `paymentAccepted` (Text). Methods only — the timing
  // and the owner's note are page copy, not a structured fact.
  const paid = PAYMENT_METHODS.filter((m) => (producer.payment_info?.methods || []).includes(m));
  if (paid.length) business.paymentAccepted = paid.map((m) => PAYMENT_ACCEPTED_NAME[m]).join(", ");

  if (producer.avg_rating != null && producer.reviews_count > 0) {
    business.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(producer.avg_rating),
      reviewCount: producer.reviews_count,
    };
  }

  // MEH-452 Gap 1: openingHoursSpecification — omitted entirely when
  // opening_hours is null/empty/unparseable (no empty array emitted).
  //
  // MEH-2142: resolved, not read off the column. Store hours became a
  // per-location fact, and this is a PUBLIC reader of that fact — the same
  // one MEH-1884 called "the visibility currency" precisely because it feeds
  // this block. Left on `producer.opening_hours` it would emit no hours at all
  // for exactly the businesses whose hours now live on their primary location,
  // which is a silent SEO regression: no error, no failing test, and the
  // structured data simply loses a field.
  // MEH-2447: «בתיאום מראש» — no opening hours to Google, or it shows «פתוח
  // עכשיו» for a place that takes visitors only by arrangement.
  const byArrangement = visitsByArrangement(producer);
  const weekHours = byArrangement ? null : parseOpeningHoursSpec(resolveStoreHours(producer));
  const closures = closuresForGoogle(producer, new Date());
  if (weekHours && closures) business.openingHoursSpecification = [...weekHours, ...closures];

  // MEH-452 Gap 2: servesCuisine from the producer's categories. Omitted
  // when there are no categories (or none with a name).
  if (producer.categories?.length > 0) {
    const cuisines = producer.categories.map((c) => c.name).filter(Boolean);
    if (cuisines.length > 0) business.servesCuisine = cuisines;
  }

  // MEH-2789: hasOfferCatalog — the products the PAGE shows, so a search
  // engine or an AI assistant reads what the business sells, not only where
  // it is. `hasOfferCatalog` is a valid property of LocalBusiness, which
  // FoodEstablishment is a subtype of, so this is purely additive: every
  // field above stays byte-identical.
  const offerCatalog = buildOfferCatalog(producer, locale);
  if (offerCatalog) business.hasOfferCatalog = offerCatalog;

  // MEH-3953: the events and experiences this business runs. schema.org
  // `event` is a property of Organization and Place, both of which
  // FoodEstablishment is, so this is additive like hasOfferCatalog above.
  const eventRefs = producerEventRefs(activities);
  if (eventRefs.length) business.event = eventRefs;

  // BreadcrumbList -------------------------------------------------------
  // Structure per MEH-172: ישראל → קטגוריה → עיר → שם העסק.
  // Category and city items are skipped when the source data is missing,
  // so the list stays valid (Google rejects breadcrumbs with gaps).
  const crumbs = [
    { name: countryLabel(locale), item: SITE_URL },
  ];
  // MEH-4605: the crumb used to carry the category NAME as `?category=`, a
  // value the list does not read (it filters by id) — the crumb pointed at
  // the unfiltered hub. Now the one helper the visible breadcrumb uses.
  if (category && primaryCategory?.id != null) {
    crumbs.push({
      name: category,
      item: `${SITE_URL}${categoryHref(primaryCategory, categoryTotals?.[String(primaryCategory.id)])}`,
    });
  }
  if (city) {
    crumbs.push({
      name: cityLabelFor(locale, city),
      item: `${SITE_URL}/producers?city=${encodeURIComponent(city)}`,
    });
  }
  crumbs.push({ name: producer.name, item: pageUrl });

  const breadcrumbList = buildBreadcrumbList(crumbs, `${pageUrl}#breadcrumb`);

  // WebPage --------------------------------------------------------------
  const webPage = {
    "@type": "WebPage",
    "@id": `${pageUrl}#webpage`,
    url: pageUrl,
    name: title,
    inLanguage: languageOf(locale).dateTag,
    isPartOf: { "@id": `${SITE_URL}#website` },
    primaryImageOfPage: structuredImageUrl(producer.images?.[0]) || undefined,
    breadcrumb: { "@id": `${pageUrl}#breadcrumb` },
    about: { "@id": `${pageUrl}#business` },
  };

  // WebSite + Organization ----------------------------------------------
  // MEH-452 Gap 3: these two site-level entities close the dangling
  // WebPage.isPartOf → `${SITE_URL}#website` reference (previously pointing
  // at an entity defined nowhere). WebSite.publisher resolves to the
  // Organization node. logo path confirmed present in /public.
  const webSite = buildWebSiteNode(locale);

  const organization = buildOrganizationNode();

  return {
    "@context": "https://schema.org",
    "@graph": [webPage, breadcrumbList, business, webSite, organization],
  };
}

/**
 * MEH-2192: the single Organization node, shared by producer pages
 * (buildJsonLd) and the homepage (buildHomeJsonLd).
 *
 * It was written out twice, identically, in those two builders — two owners
 * for one entity, and the exact shape that lets a field land on one surface
 * and not the other. Extracted so `description` and `sameAs` could be added
 * once rather than twice.
 *
 * `Organization`, deliberately NOT `LocalBusiness`: mehamakor is a directory
 * of businesses, not a business with a storefront. The LocalBusiness subtype
 * carries address/geo/openingHours semantics that would be false here — the
 * producers each have their own FoodEstablishment node (see buildJsonLd).
 *
 * `description` is SITE_DESCRIPTION (lib/constants.js) — the same sentence
 * /llms.txt (lib/llms-txt.js) and every meta description carry, so every surface that
 * describes the site says one thing (MEH-3424 / ADR-043). CANONICAL_SENTENCE,
 * which held this field from MEH-2192 until then, is the `slogan`.
 */
export function buildOrganizationNode() {
  return {
    "@type": "Organization",
    "@id": `${SITE_URL}#organization`,
    name: BRAND_NAME,
    // MEH-2192: the Latin form answer engines and Google's entity graph key
    // on; same constant the sitemap/share surfaces already use (MEH-476).
    alternateName: BRAND_NAME_LATIN,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    // MEH-3424 / ADR-043: the brand sentence moved here from `description`.
    slogan: CANONICAL_SENTENCE,
    logo: {
      "@type": "ImageObject",
      url: `${SITE_URL}/logo.png`,
    },
    sameAs: BRAND_SAME_AS,
    // MEH-2192: a named founder is the E-E-A-T signal the card asked for —
    // the value is the /about signature, never a second spelling.
    // schema.org `founder` takes an array; one founder today (MEH-4779).
    founder: FOUNDERS.map(({ name }) => ({ "@type": "Person", name })),
    // MEH-2109 (ora phase 1, "Organization schema completeness"): how to reach
    // us, and the country only. Mehamakor has no storefront, so no street
    // address (Sapir 07/12: country only until she says otherwise).
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      url: `${SITE_URL}/contact`,
      availableLanguage: LOCALES,
    },
    address: { "@type": "PostalAddress", addressCountry: "IL" },
  };
}

/**
 * MEH-2851: the single WebSite node, shared by producer pages (buildJsonLd)
 * and the homepage (buildHomeJsonLd) —
 * the same one-owner shape as buildOrganizationNode (MEH-2192), so a field
 * cannot land on one surface and miss the other.
 *
 * `alternateName` is the Latin site name. Google reads the site name from
 * WebSite structured data on the home page (`name` + `alternateName`); until
 * this, only the Organization node said "Mehamakor", and a search for
 * «mehamakor» was auto-corrected to «hamakor».
 */
function buildWebSiteNode(locale = "he") {
  return {
    "@type": "WebSite",
    "@id": `${SITE_URL}#website`,
    url: SITE_URL,
    name: BRAND_NAME,
    alternateName: BRAND_NAME_LATIN,
    inLanguage: languageOf(locale).dateTag,
    publisher: { "@id": `${SITE_URL}#organization` },
  };
}

/**
 * MEH-804: homepage site-level JSON-LD. Emits the Organization + WebSite
 * graph (the homepage previously carried no structured data at all). The
 * SearchAction it used to add was removed in MEH-3638 (Google retired the
 * sitelinks search box; the site's search is /producers?q=, linked from the
 * header, not from markup). Its two nodes come from buildOrganizationNode()
 * and buildWebSiteNode(), the same builders buildJsonLd() uses, so the
 * `#organization` / `#website` @ids match across pages. Standalone — the
 * homepage has no producer FoodEstablishment to describe.
 */
export function buildHomeJsonLd(locale = "he") {
  // MEH-2192: was a second, hand-written copy of the same node. Now the one
  // builder, so the two surfaces cannot describe the entity differently.
  const organization = buildOrganizationNode();

  // MEH-3638: no SearchAction. Google retired the sitelinks search box on
  // 21/11/2024 (developers.google.com/search/blog/2024/10/sitelinks-search-box);
  // the markup did nothing since. The WebSite node stays — Google reads the
  // site name from it.
  const webSite = buildWebSiteNode(locale);

  return {
    "@context": "https://schema.org",
    "@graph": [organization, webSite],
  };
}

/**
 * Build Next.js metadata object. Used by generateMetadata on both routes.
 */
export function buildProducerMetadata(producer, locale = "he") {
  if (!producer) return { title: producerSeoT(locale)("not_found", { brand: brandFor(locale) }) };

  const description = buildDescription(producer, locale);
  const pageUrl = buildPageUrl(producer);
  // MEH-3329: its own photo first; a business with no photo gets its branded
  // card (name, type · city, brand pill — app/og/business/[file]/route.js)
  // instead of the generic site image.
  const img = ogImage(producer.images?.[0]) || producerOgCardUrl(producer);

  return {
    title: buildTitle(producer, locale),
    description,
    openGraph: {
      title: producer.name,
      description,
      url: pageUrl,
      // MEH-2590: no image → the branded site image, never an omitted key.
      // HOT-017 (MEH-782) omitted it expecting the layout's og:image to be
      // inherited; it is not — a page-level `openGraph` replaces the layout's,
      // so imageless business pages shared with no preview image at all.
      images: [{ url: img || siteOgImageUrl(locale), width: 1200, height: 630 }],
      type: "website",
      locale: "he_IL",
      siteName: brandNameFor(locale),
    },
    // MEH-1062 (SEO-05): entity-specific Twitter/X card. Reuses the same
    // OG-transformed image + producer name so the card shows the producer,
    // not the layout's generic site image. MEH-2590: site image when none.
    twitter: {
      card: "summary_large_image",
      title: producer.name,
      description,
      images: [img || siteOgImageUrl(locale)],
    },
  };
}

/** MEH-2461: the page of whoever runs the event. A business → /producer/{id};
 *  an organizer → /organizers/{slug} (its /producer/{id} 404s since MEH-2459),
 *  or no URL at all when the organizer has no slug yet. */
function eventOwnerUrl(event) {
  if (event.owner_kind === "organizer") {
    return event.owner_slug ? `${SITE_URL}/organizers/${event.owner_slug}` : null;
  }
  return event.producer_id ? `${SITE_URL}/producer/${event.producer_id}` : null;
}

/**
 * MEH-1062: schema.org/Event JSON-LD for the /events/[id] detail page (which
 * previously carried no structured data — only metadata + OG). Emits a
 * `@graph` of [Event, BreadcrumbList] from one <script>, mirroring the
 * producer buildJsonLd pattern. Only fields present in the event payload are
 * emitted — omit, never invent (MEH-741 precedent). Event shape: backend
 * EventOut (backend/app/schemas/schemas.py:1742). All values are serialized
 * by the caller via JSON.stringify — no raw interpolation into HTML.
 */
/**
 * MEH-3177: the Israel UTC offset ("+02:00" / "+03:00") on a calendar date, so
 * a local "2026-11-20T18:00" start becomes an unambiguous instant. Without an
 * offset Google reads the time in the crawler's zone. Returns "" when the
 * runtime cannot tell (the time then stays as it was — never a wrong offset).
 */
export function israelOffset(date, time = "12:00") {
  // The wall time is local, so read the offset twice: once at the wall time
  // taken as UTC, then again at the instant that offset gives. The second read
  // is right on DST days too (01:30 on the spring-forward Friday is still +02).
  const read = (d) => {
    const name = dateTimeFormat("en-US", {
      // guard-ok: reads the UTC offset of a given event date, not today or the time now.
      timeZone: MARKET_TIME_ZONE,
      timeZoneName: "longOffset",
    })
      .formatToParts(d)
      .find((p) => p.type === "timeZoneName")?.value;
    const m = name && name.match(/GMT([+-])(\d{2}):?(\d{2})/);
    if (!m) return null;
    const mins = (Number(m[2]) * 60 + Number(m[3])) * (m[1] === "-" ? -1 : 1);
    return { text: `${m[1]}${m[2]}:${m[3]}`, mins };
  };
  try {
    const wall = new Date(`${date}T${time}:00Z`);
    if (Number.isNaN(wall.getTime())) return "";
    const first = read(wall);
    if (!first) return "";
    const second = read(new Date(wall.getTime() - first.mins * 60000));
    return (second || first).text;
  } catch {
    // a runtime without this time zone name: the event goes out with no offset
    return "";
  }
}

/**
 * MEH-4605: an event page's <title> part and meta description, both carrying
 * the event's own date. «האירוע חוזר כל שבוע» (MEH-4082) saves a separate
 * event per week with the same title and text, so without the date every
 * week's page had the same title and description in search results. Each
 * week stays its own page (its own date, places and sign-ups; the past ones
 * end), so the date tells them apart rather than a canonical to one of them.
 * The date reads as the event row does (format-date «long»: יום שישי, 18
 * בדצמבר); the description adds the time, for two events on one day.
 * @param {{ title?: string, event_date?: string, event_time?: string|null, end_time?: string|null, description?: string|null }} event
 * @param {string} locale
 * @param {string} fallbackDescription used when the event has no text of its own
 * @returns {{ title: string, description: string }}
 */
export function buildEventMetaText(event, locale, fallbackDescription) {
  const { title = "", event_date, event_time, end_time, description } = event ?? {};
  const date = formatDate(event_date, locale, "long");
  if (!date) return { title, description: clampDescription(description) || fallbackDescription };
  const time = formatTimeRange(event_time, end_time);
  const when = time ? `${date}, ${time}` : date;
  const sep = " · ";
  const text = clampDescription(description, DESCRIPTION_MAX - when.length - sep.length) || fallbackDescription;
  return { title: `${title}${sep}${date}`, description: `${when}${sep}${text}` };
}

export function buildEventJsonLd(event, locale = "he") {
  if (!event) return null;
  const eventUrl = `${SITE_URL}/events/${event.id}`;

  // startDate: event_date (required on EventOut) + optional event_time (HH:MM).
  let startDate = event.event_date || undefined;
  if (startDate && event.event_time) {
    const t = String(event.event_time).slice(0, 5);
    startDate = `${startDate}T${t}${israelOffset(event.event_date, t)}`;
  }

  // MEH-2469: endDate (Google "recommended") — same day, only with a start
  // time (the API rejects an end without a start).
  const endDate =
    event.event_date && event.event_time && event.end_time
      ? `${event.event_date}T${String(event.end_time).slice(0, 5)}${israelOffset(event.event_date, String(event.end_time).slice(0, 5))}`
      : undefined;

  const ev = {
    "@type": "Event",
    "@id": `${eventUrl}#event`,
    name: event.title,
    url: eventUrl,
    // MEH-3177: a cancelled event stays reachable by link; say so (the
    // experience builder below already did, MEH-1419).
    eventStatus:
      event.is_active === false
        ? "https://schema.org/EventCancelled"
        : "https://schema.org/EventScheduled",
  };
  if (startDate) ev.startDate = startDate;
  if (endDate) ev.endDate = endDate;
  if (event.description) ev.description = event.description;
  if (event.image_url) ev.image = structuredImageUrl(event.image_url) || undefined;

  // location — a Place, only when we actually have a venue name or city.
  // Attendance mode is asserted OFFLINE only alongside a real location.
  if (event.location || event.city) {
    const place = { "@type": "Place", name: event.location || event.city };
    if (event.city) {
      place.address = {
        "@type": "PostalAddress",
        addressLocality: event.city,
        addressCountry: "IL",
      };
    }
    if (event.lat && event.lng) {
      place.geo = {
        "@type": "GeoCoordinates",
        latitude: event.lat,
        longitude: event.lng,
      };
    }
    ev.location = place;
    ev.eventAttendanceMode = "https://schema.org/OfflineEventAttendanceMode";
  }

  if (event.producer_name) {
    ev.organizer = { "@type": "Organization", name: event.producer_name };
    const ownerUrl = eventOwnerUrl(event);
    if (ownerUrl) ev.organizer.url = ownerUrl;
  }

  // offers — price is a required int on EventOut (0 = free); emit the real
  // value. registration_url when present, else the event page.
  // MEH-4423: «מחיר בפנייה» has no price — the Offer says where to ask and
  // carries no price (a 0 would tell a parser it is free).
  if (event.price_on_request) {
    ev.offers = { "@type": "Offer", url: event.registration_url || eventUrl };
  } else if (event.price != null) {
    ev.offers = {
      "@type": "Offer",
      price: String(event.price),
      priceCurrency: MARKET.currency,
      url: event.registration_url || eventUrl,
    };
  }
  applyEventCapacity(ev, event);

  // Breadcrumb: ישראל → בית העסק (when named) → האירוע.
  const crumbs = [
    { name: countryLabel(locale), item: SITE_URL },
  ];
  const ownerCrumbUrl = eventOwnerUrl(event);
  if (event.producer_name && ownerCrumbUrl) {
    crumbs.push({ name: event.producer_name, item: ownerCrumbUrl });
  }
  crumbs.push({ name: event.title, item: eventUrl });

  return {
    "@context": "https://schema.org",
    "@graph": [ev, buildBreadcrumbList(crumbs, `${eventUrl}#breadcrumb`)],
  };
}

/** MEH-2478: a Decimal from the API ("45.00") as a schema.org price ("45"),
 *  or null when it is not a non-negative number. */
function toPrice(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? String(n) : null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_HOUR = 60;

/** MEH-3348: "YYYY-MM-DDTHH:MM+offset" for a start + duration that ends the
 *  same day; null otherwise (a workshop past midnight states no end). */
function experienceEnd(date, time, durationMinutes) {
  const duration = Number(durationMinutes);
  if (!Number.isInteger(duration) || duration <= 0) return null;
  const [h, m] = time.split(":").map(Number);
  const total = h * MINUTES_PER_HOUR + m + duration;
  if (total >= MINUTES_PER_DAY) return null;
  const pad = (n) => String(n).padStart(2, "0");
  const end = `${pad(Math.floor(total / MINUTES_PER_HOUR))}:${pad(total % MINUTES_PER_HOUR)}`;
  return `${date}T${end}${israelOffset(date, end)}`;
}

/**
 * Who holds the workshop, with the public business page when there is one.
 * MEH-3348 (the page), MEH-4467: a host with a business is named by it; her own
 * name is not for a search engine.
 */
function experienceOrganizer(host) {
  const organizer = host.producer_name
    ? { "@type": "Organization", name: host.producer_name }
    : { "@type": "Person", name: host.name };
  if (host.producer_slug) organizer.url = `${SITE_URL}/${encodeURIComponent(host.producer_slug)}`;
  else if (host.producer_id) organizer.url = `${SITE_URL}/producer/${host.producer_id}`;
  return organizer;
}

/**
 * MEH-2478: schema.org/Event JSON-LD for /experiences/[id]. Google's event
 * docs ask for one Event per page with name + startDate + location, so this
 * returns null — no Event markup at all — unless the experience has a
 * concrete date AND a city to place it in. A recurring experience is
 * described by the dated occurrence the page itself shows (event_date).
 * Shape: backend ExperienceDetailOut, as served to a stranger (address and,
 * for a home experience, lat/lng already removed by the API).
 */
export function buildExperienceJsonLd(experience, locale = "he") {
  if (!experience?.id || !experience.title) return null;
  // MEH-4020: a by-arrangement workshop's date is a placeholder — no Event.
  const date =
    !experience.by_arrangement &&
    typeof experience.event_date === "string" && ISO_DATE.test(experience.event_date)
      ? experience.event_date.slice(0, 10)
      : null;
  const city = typeof experience.city === "string" ? experience.city.trim() : "";
  const url = `${SITE_URL}/experiences/${experience.id}`;
  const breadcrumb = buildBreadcrumbList(
    [
      { name: countryLabel(locale), item: SITE_URL },
      { name: experience.title, item: url },
    ],
    `${url}#breadcrumb`,
  );
  // MEH-3348: no date or no city → still no Event (Google's rule above), but
  // the page keeps its BreadcrumbList instead of carrying no markup at all.
  if (!date || !city) return { "@context": "https://schema.org", "@graph": [breadcrumb] };

  const time = /^\d{2}:\d{2}/.test(String(experience.event_time ?? ""))
    ? String(experience.event_time).slice(0, 5)
    : null;

  const place = {
    "@type": "Place",
    name: city,
    address: { "@type": "PostalAddress", addressLocality: city, addressCountry: "IL" },
  };
  if (typeof experience.lat === "number" && typeof experience.lng === "number") {
    place.geo = { "@type": "GeoCoordinates", latitude: experience.lat, longitude: experience.lng };
  }

  const ev = {
    "@type": "Event",
    "@id": `${url}#event`,
    name: experience.title,
    url,
    startDate: time ? `${date}T${time}${israelOffset(date, time)}` : date,
    // MEH-1419: a host-cancelled experience stays reachable by link.
    eventStatus:
      experience.is_active === false
        ? "https://schema.org/EventCancelled"
        : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: place,
  };
  if (experience.description) ev.description = experience.description;
  if (experience.image_url) ev.image = structuredImageUrl(experience.image_url) || undefined;
  if (experience.host?.name) ev.organizer = experienceOrganizer(experience.host);
  // MEH-3348: endDate = start + duration, only with a start time.
  const end = time ? experienceEnd(date, time, experience.duration_minutes) : null;
  if (end) ev.endDate = end;
  // price_per_person NULL means free (ExperienceCreate), so it is a real 0 —
  // unless it is «מחיר בפנייה» (MEH-4423): then no price at all.
  ev.offers = experience.price_on_request
    ? { "@type": "Offer", url: experience.registration_url || url }
    : {
        "@type": "Offer",
        price: toPrice(experience.price_per_person) ?? "0",
        priceCurrency: MARKET.currency,
        url: experience.registration_url || url,
      };
  applyEventCapacity(ev, experience);

  return { "@context": "https://schema.org", "@graph": [ev, breadcrumb] };
}

/**
 * MEH-3348: schema.org Organization + BreadcrumbList for /organizers/[slug],
 * which carried no structured data. Only what the page shows: name, text,
 * photos, city, founding year and public links. Its events are described on
 * their own pages (a cross-page @id is not resolved by Google, so none here).
 */
export function buildOrganizerJsonLd(organizer, locale = "he") {
  if (!organizer?.slug || !organizer.name) return null;
  const url = `${SITE_URL}/organizers/${encodeURIComponent(organizer.slug)}`;
  const org = { "@type": "Organization", "@id": `${url}#organizer`, name: organizer.name, url };
  const description = organizer.short_description || organizer.description;
  if (description) org.description = description;
  const images = (organizer.images || []).map(structuredImageUrl).filter(Boolean);
  if (images.length) org.image = images;
  if (organizer.city) {
    org.address = {
      "@type": "PostalAddress",
      addressLocality: organizer.city,
      addressCountry: "IL",
    };
  }
  if (/^\d{4}$/.test(String(organizer.established_year ?? ""))) {
    org.foundingDate = String(organizer.established_year);
  }
  const website = (organizer.website || "").trim();
  const facebook = (organizer.facebook || "").trim();
  const sameAs = [
    website ? (/^https?:\/\//i.test(website) ? website : `https://${website}`) : null,
    instagramUrl(organizer.instagram),
    /^https?:\/\//i.test(facebook) ? facebook : null,
    /^https?:\/\//i.test(organizer.tiktok || "") ? organizer.tiktok : null,
  ].filter(Boolean);
  if (sameAs.length) org.sameAs = [...new Set(sameAs)];
  const crumbs = [
    { name: countryLabel(locale), item: SITE_URL },
    { name: organizer.name, item: url },
  ];
  return {
    "@context": "https://schema.org",
    "@graph": [org, buildBreadcrumbList(crumbs, `${url}#breadcrumb`)],
  };
}

/** What a search engine is told for each join state (lib/group-buy-join.js). */
const GROUP_BUY_AVAILABILITY = {
  open: "https://schema.org/InStock",
  full: "https://schema.org/SoldOut",
  closed: "https://schema.org/OutOfStock",
  ended: "https://schema.org/OutOfStock",
};

/**
 * MEH-2478: schema.org Product + Offer for /group-buys/[id]. The offer is the
 * GROUP price (the price the page is about), in ILS, InStock only while the
 * group buy can be joined, valid until the deadline's date. GroupBuyOut has
 * no image field, so no `image` is emitted — omit, never invent.
 */
export function buildGroupBuyJsonLd(groupBuy, locale = "he", now = new Date()) {
  const name = groupBuy?.product_name || groupBuy?.title;
  const price = toPrice(groupBuy?.price_per_unit_group);
  if (!groupBuy?.id || !name || price == null) return null;

  const url = `${SITE_URL}/group-buys/${groupBuy.id}`;
  const producerUrl = groupBuy.producer_id
    ? `${SITE_URL}/producer/${groupBuy.producer_id}`
    : null;

  const offer = {
    "@type": "Offer",
    price,
    priceCurrency: MARKET.currency,
    availability: GROUP_BUY_AVAILABILITY[groupBuyJoinState(groupBuy, now)],
    url,
  };
  // Review #3726: the deadline's ISRAEL date — a naive-UTC 22:30 on 1 Nov is
  // 2 Nov here, and slicing the string would state the day before.
  const deadline = parseNaiveUtc(groupBuy.deadline);
  if (deadline) offer.priceValidUntil = israelToday(deadline);
  if (groupBuy.producer_name) {
    offer.seller = { "@type": "Organization", name: groupBuy.producer_name };
    if (producerUrl) offer.seller.url = producerUrl;
  }

  const product = { "@type": "Product", "@id": `${url}#product`, name, url, offers: offer };
  if (groupBuy.description) product.description = groupBuy.description;

  const crumbs = [{ name: countryLabel(locale), item: SITE_URL }];
  if (groupBuy.producer_name && producerUrl) {
    crumbs.push({ name: groupBuy.producer_name, item: producerUrl });
  }
  crumbs.push({ name: groupBuy.title || name, item: url });
  return {
    "@context": "https://schema.org",
    "@graph": [product, buildBreadcrumbList(crumbs, `${url}#breadcrumb`)],
  };
}

/**
 * MEH-1935: JSON-LD for a diet landing page (/producers/diet/[dietSlug]).
 *
 * Emits a `@graph` of [ItemList, FAQPage, BreadcrumbList] from ONE
 * <script type="application/ld+json">, mirroring the producer/event pattern.
 * Callers must render it through serializeJsonLd() like every other site —
 * this returns a plain object and never touches HTML itself.
 *
 * BreadcrumbList goes through the shared buildBreadcrumbList() owner (MEH-1062)
 * rather than a fourth inline literal, per MEH-271's one-owner rule.
 *
 * The ItemList carries the businesses ACTUALLY rendered on the page (the SSR'd
 * first page of the filtered grid), not the full filtered total — a structured
 * -data list that claims items a crawler cannot see on the page is exactly the
 * mismatch Google's Rich Results tests flag.
 *
 * @param {object}   args
 * @param {string}   args.label     the diet label (H1) — dietPageLabel(), i.e. messages filter_axes.<key>.label
 * @param {string}   args.pageUrl   absolute, locale-correct page URL
 * @param {string}   args.intro     the editorial intro paragraph
 * @param {{question: string, answer: string}[]} args.faq
 * @param {{name: string, url: string}[]} args.items rendered businesses
 * @param {string}   args.locale
 * @param {string}   args.producersUrl absolute URL of the /producers hub
 * @param {string}   args.producersLabel breadcrumb label for the hub
 */
export function buildDietPageJsonLd({
  label,
  pageUrl,
  intro,
  faq = [],
  items = [],
  locale = "he",
  producersUrl,
  producersLabel,
}) {
  if (!label || !pageUrl) return null;

  // next-intl's t.raw() returns the KEY PATH (a string) when a message is
  // missing, not undefined — so a locale that lost its `faq` array would reach
  // `.map` on a string and throw at render time. Coerce non-arrays to empty;
  // the copy-contract test is what keeps a locale from silently losing it.
  const questions = Array.isArray(faq) ? faq : [];
  const entries = Array.isArray(items) ? items : [];

  const itemList = {
    "@type": "ItemList",
    "@id": `${pageUrl}#itemlist`,
    name: label,
    description: intro || undefined,
    numberOfItems: entries.length,
    itemListElement: entries.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      url: it.url,
    })),
  };

  // Google requires every FAQPage to carry at least one question; emitting an
  // empty mainEntity is an invalid-structured-data error, so drop the entity
  // entirely rather than shipping a hollow one.
  const faqPage =
    questions.length > 0
      ? {
          "@type": "FAQPage",
          "@id": `${pageUrl}#faq`,
          inLanguage: languageOf(locale).dateTag,
          mainEntity: questions.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: { "@type": "Answer", text: f.answer },
          })),
        }
      : null;

  const crumbs = [
    { name: countryLabel(locale), item: SITE_URL },
  ];
  if (producersUrl && producersLabel) {
    crumbs.push({ name: producersLabel, item: producersUrl });
  }
  crumbs.push({ name: label, item: pageUrl });

  return {
    "@context": "https://schema.org",
    "@graph": [
      itemList,
      ...(faqPage ? [faqPage] : []),
      buildBreadcrumbList(crumbs, `${pageUrl}#breadcrumb`),
    ],
  };
}

/**
 * MEH-1062: standalone schema.org/BreadcrumbList for the recipe detail page
 * (/[slug]/recipes/[recipe_id]). RecipeJsonLd.jsx (MEH-591) still owns the
 * Recipe entity, untouched; this adds the missing breadcrumb trail as a
 * second <script> tag. Trail: ישראל → בית העסק → המתכון.
 *
 * @param producer producer object (name, slug/id) from the recipe page
 * @param recipe recipe object (title)
 * @param canonicalUrl the page's relative canonical (e.g. `/slug/recipes/id`)
 */
export function buildRecipeBreadcrumbJsonLd(
  producer,
  recipe,
  canonicalUrl,
  locale = "he",
) {
  if (!producer || !recipe) return null;
  const recipeUrl = `${SITE_URL}${canonicalUrl}`;
  const crumbs = [
    { name: countryLabel(locale), item: SITE_URL },
    { name: producer.name, item: buildPageUrl(producer) },
    { name: recipe.title, item: recipeUrl },
  ];
  return {
    "@context": "https://schema.org",
    ...buildBreadcrumbList(crumbs, `${recipeUrl}#breadcrumb`),
  };
}
