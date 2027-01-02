// @ts-check
/**
 * Module:   slug
 * Purpose:  Cheap slug-shape guard for the root catch-all route — reject bot
 *           probes (/wp-admin, /.env, /xmlrpc.php …) BEFORE any backend fetch.
 * Does NOT: resolve slugs to producers (that's app/[locale]/[slug]/page.js).
 * History:  MEH-1045 (fast-404 bot-hardening); MEH-1119 (extracted out of
 *           [slug]/page.js so the page file exports only valid Next Page fields
 *           — a non-Page `export` breaks `next build --webpack` type-check);
 *           MEH-2148 (16 missing real routes added + `isReserved` for the
 *           drift guard — RESERVED now also gates the chrome-unmount decision
 *           in lib/producer-route.js, so a gap here hides the nav on a real
 *           page, not just skips a fetch).
 */

import SHARED from "@/lib/server-constants.json";

// Reserved root paths that must NOT be treated as a slug.
// Next.js static routes already win at routing, but this guards
// fetch attempts in case of edge cases / direct calls.
//
// MEH-2148: this set stopped being advisory. `isProducerDetail` (producer-route.js)
// now asks `isSlugShaped` whether a single-segment path is a business page, so a
// REAL route missing from here reads as a business slug and BottomNav +
// ChatWidgetLazy unmount on it. Sixteen real `app/[locale]/` directories were
// missing (measured, not assumed) — every one added below. The drift test in
// __tests__/ProducerRouteGate.test.jsx reads the directory listing and fails on
// the next one, so this list cannot silently fall behind the router again.

const RESERVED = new Set([
  "about", "admin", "favorites", "login", "map",
  "p", "producer", "rate", "register", "settings", "terms",
  "upgrade", "messages", "discover", "publish", "newsletter", "my-orders",
  "cart", // MEH-4069 follow-up: «העגלות שלי»
  "categories", // MEH-4615: «כל הקטגוריות»
  "surprise", // 02/01/2027: «הפתיעו אותי»
  "my-group-buys", // MEH-3609
  "api", "_next", "favicon.ico", "manifest.json",
  "robots.txt", "sitemap.xml", "sw.js",
  "monitoring", // MEH-2976: Sentry tunnel (next.config.js tunnelRoute)
  // MEH-2148: real `app/[locale]/` route directories that were absent.
  "accessibility", "contact", "dev", "events", "experiences",
  "forgot-password", "group-buys", "home", "join", "privacy",
  "producers", "ref", "reset-password", "search", "share",
  "verify-email",
  // MEH-2324: the owner-claim page.
  "claim",
  // Owner MCP (refs MEH-2109): the AI-app consent page /oauth/authorize.
  "oauth",
  // MEH-3216 stage 5a: the buyer's order status page /order/[id].
  "order",
  // MEH-4424: the order-copy verify and unsubscribe pages /order-destinations/*.
  "order-destinations",
  // MEH-2974: the owner-invite page — the approved-business sibling of
  // /claim, and reserved for the same two reasons: a business whose slug is
  // "owner-invite" would collide with it, and `isProducerDetail` would
  // otherwise read the path as a business page and unmount the site chrome on
  // it. Caught by the MEH-2148 drift test in ProducerRouteGate.test.jsx,
  // which is the second registry this route needs — `lib/static-routes.json`
  // is the first.
  "owner-invite",
  // MEH-3526: the order-staff invite page, reserved for the same two reasons.
  "staff-invite",
  // MEH-3377: the read-only preview of an unpublished draft. Reserved for the
  // same two reasons as the two above.
  "draft-preview",
  // MEH-3896: the short preview (/v/<code>) and claim (/c/<code>) links.
  "v", "c",
  // MEH-2109: /pricing redirects to /join/pricing (next.config.js), so a
  // business slug "pricing" would never be reachable.
  "pricing",
  // MEH-2461: public organizer pages (/organizers/{slug}).
  "organizers",
  // MEH-3994: the stories (/stories/{slug}) — a business slug "stories"
  // would collide, and isProducerDetail would drop the site chrome there.
  "stories",
  // MEH-2576: where the middleware rewrites a deleted business's URL.
  "business-gone",
  // MEH-2618: the delivery-waitlist unsubscribe page.
  "delivery-waitlist",
  // MEH-2633: the community-suggestion form. Reserved for the same reason as
  // every entry above — a business whose slug is "recommend" would otherwise
  // collide with the page, and this is the gate that also decides whether the
  // site chrome unmounts.
  "recommend",
  // MEH-2648: the rescue-bags list. Reserved for the same two reasons as
  // every entry above — a business whose slug is "rescue" would collide with
  // the page, and this set is also what decides whether the site chrome
  // unmounts. Measured while building chunk 4: before this entry the app
  // asked the backend for `/producers/by-slug/rescue` on every visit to
  // /rescue, which is the exact failure the MEH-2148 drift guard exists for.
  "rescue",
  // MEH-2768: the sign-up cancel link (/registration/{token}).
  "registration",
  // MEH-3079: the weekly-summary unsubscribe page (/unsubscribe/weekly).
  "unsubscribe",
  // MEH-3248: the confirmation after an account deletion.
  "account-deleted",
  // MEH-3393: the monthly page-freshness confirm page (/freshness/confirm).
  "freshness",
  // MEH-4568: the pre-holiday hours confirm page (/holiday-hours/confirm).
  "holiday-hours",
  // MEH-2109: the public MCP server docs page (/mcp).
  "mcp",
  // Refs MEH-4467: the help page.
  "help",
]);

// Real slugs are produced by backend _slugify
// (backend/app/services/producer_import.py:34-41 — lowercase, charset
// [\w ֐-׿ -], max 100 chars, never contains a dot), so anything
// outside that shape can be rejected BEFORE the backend fetch.
const SLUG_SHAPE = /^[a-z0-9_֐-׿-]{1,100}$/;
// Well-known scanner path prefixes that ARE slug-shaped (wp-admin etc.).
const SCANNER_PREFIXES = ["wp-", "wordpress", "xmlrpc", "phpmyadmin", "cgi-"];

/**
 * MEH-2148: read-only view of RESERVED for the drift test. Exported as a
 * predicate rather than the Set itself so no caller can mutate the live set —
 * the guard needs to READ the list, not own it.
 * @param {string} name
 * @returns {boolean}
 */
export function isReserved(name) {
  return RESERVED.has(String(name || "").toLowerCase());
}

/**
 * MEH-2534: the route param / pathname segment as the business's real slug.
 *
 * Next hands a non-ASCII dynamic segment over still percent-encoded — measured
 * on `next dev` 16.3: `/חוות-הגליל` arrives as `%D7%97…`. SLUG_SHAPE has no
 * `%`, so every Hebrew slug (which `_slugify` mints for self-registered
 * businesses, MEH-1817) failed `isSlugShaped` and its page went straight to
 * notFound() — and `encodeURIComponent` on the raw param double-encoded the
 * backend lookup. Decoding an already-decoded slug is a no-op (no `%` in a
 * valid slug); a malformed escape is returned untouched and then fails the
 * shape check as before.
 * @param {string} raw
 * @returns {string}
 */
export function decodeSlugParam(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * True when `slug` could be a real producer slug (cheap shape check only).
 * @param {string} slug
 * @returns {boolean}
 */
export function isSlugShaped(slug) {
  if (!slug) return false;
  const s = slug.toLowerCase();
  if (RESERVED.has(s)) return false;
  // Dots never appear in generated slugs — kills /.env, /foo.php, /a.txt.
  if (s.includes(".")) return false;
  if (SCANNER_PREFIXES.some((p) => s.startsWith(p))) return false;
  return SLUG_SHAPE.test(s);
}

// MEH-3914: the address an admin types for a business, in the shape the
// backend stores (slug_utils.is_latin_slug, LATIN_SLUG_MAX 40) after the same
// normalising as _guard_supplied_slug (lower-case, spaces → hyphens).
// Checked per hyphen-separated part, so no nested-quantifier regex
// (security/detect-unsafe-regex): non-empty parts = single inner hyphens.
const LATIN_SLUG_MAX = SHARED.latin_slug_max;
const LATIN_PART = /^[a-z0-9]+$/;

/** @param {string} raw */
export function normaliseLatinSlug(raw) {
  return raw.trim().toLowerCase().replace(/\s+/g, "-");
}

/** @param {string} slug an already-normalised slug */
export function isLatinSlug(slug) {
  return (
    slug.length > 0 &&
    slug.length <= LATIN_SLUG_MAX &&
    slug.split("-").every((part) => LATIN_PART.test(part))
  );
}
