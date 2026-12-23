// @ts-check
/**
 * Module:   presence-prefill
 * Purpose:  Turn a link the owner gave on /join/check into suggested answers
 *           for the presence check (MEH-4407 prefill, Sapir 23/12: «שכבר
 *           נסמן חלק מהשאלות אוטומטית»). Her own website goes through the
 *           signup scan (POST /register/producer/import/scan); an Instagram,
 *           Facebook or Wolt link is only recognised by its host, never
 *           fetched (their terms bar automated collection; Wolt terms 12.3).
 * Does NOT: call the server (lib/presence-read.js does), score
 *           (lib/presence-check.js), or answer anything for her: a suggestion
 *           is only pre-selected, and she confirms it or picks another. What
 *           the page does not show stays an open question, never «no».
 * Related:  backend/app/routers/signup_import.py (scan_for_signup) ·
 *           lib/presence-check.js (QUESTIONS) · __tests__/presence-prefill.test.js.
 */

/** @typedef {Record<string, string>} Suggestions question id → answer id */

/**
 * Ordering sites where the business is a page of the platform's (QuickFood,
 * mypips, Wolt): a link to one means customers order online there.
 */
const ORDERING_HOSTS = ["wolt.com", "quickfood.co.il", "mypips.app", "mypips.link"];
const SOCIAL_HOSTS = ["instagram.com", "instagr.am", "facebook.com", "fb.com", "fb.me"];
// Pages that are never a business's own website (the same idea as
// backend services/business_identity.py _SHARED_HOSTS): nothing is read and
// nothing suggested, since a link there says nothing about her own site.
const OTHER_HOSTS = ["linktr.ee", "wa.me", "api.whatsapp.com", "tiktok.com", "google.com", "goo.gl", "maps.app.goo.gl"];

/**
 * The link's host without «www.», or null when it is not a web link.
 * @param {string} raw
 */
export function webLinkHost(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/** @param {string} host @param {string[]} list */
const onHost = (host, list) => list.some((h) => host === h || host.endsWith(`.${h}`));

/**
 * What kind of link it is: "social" and "ordering" are read from the host
 * alone; "site" is anything else, which the scan may read.
 * @param {string} raw
 * @returns {"social" | "ordering" | "other" | "site" | null}
 */
export function linkKind(raw) {
  const host = webLinkHost(raw);
  if (!host) return null;
  if (onHost(host, SOCIAL_HOSTS)) return "social";
  if (onHost(host, ORDERING_HOSTS)) return "ordering";
  if (onHost(host, OTHER_HOSTS)) return "other";
  return "site";
}

/**
 * Suggestions from the link alone, before (or instead of) a scan.
 * @param {string} raw
 * @returns {Suggestions}
 */
export function suggestFromLink(raw) {
  const kind = linkKind(raw);
  // A profile in a field that asks for the website: most likely the only
  // page the business has. She confirms it on the question.
  if (kind === "social") return { website: "social_only" };
  if (kind === "ordering") return { ordering: "online" };
  return {};
}

/**
 * Suggestions from what the scan read on her own website. Only what the
 * page shows is suggested; a field the scan did not find suggests nothing.
 * @param {{ ok?: boolean, products?: { price_min?: unknown }[], opening_hours?: string[],
 *   store?: string | null, whatsapp_link?: boolean } | null | undefined} scan
 * @returns {Suggestions}
 */
export function suggestFromScan(scan) {
  if (!scan?.ok) return {};
  /** @type {Suggestions} */
  const out = { website: "yes" };
  const products = Array.isArray(scan.products) ? scan.products : [];
  // Products with a price only: a page whose markup has no price may still
  // print one, so «no prices» would be a guess (open, never a wrong answer).
  if (products.some((p) => p?.price_min != null && p.price_min !== "")) out.products = "with_prices";
  if (scan.store) out.ordering = "online";
  else if (scan.whatsapp_link) out.ordering = "whatsapp";
  // The question also asks about pickup days and delivery areas, which the
  // page's hours do not show: hours found answer it in part.
  if (Array.isArray(scan.opening_hours) && scan.opening_hours.length > 0) out.hours = "partly";
  return out;
}

/** @param {unknown} price */
const has = (price) => price != null && price !== "";

/**
 * Suggestions from the products read off a screenshot of her price list or menu.
 * @param {{ price_min?: unknown, variants?: { price?: unknown }[] }[]} rows
 * @returns {Suggestions}
 */
export function suggestFromRows(rows) {
  if (rows.length === 0) return {};
  // MEH-4554: a product sold in sizes carries its prices on the sizes.
  const priced = rows.some((r) => has(r.price_min) || r.variants?.some((v) => has(v.price)));
  return { products: priced ? "with_prices" : "no_prices" };
}
