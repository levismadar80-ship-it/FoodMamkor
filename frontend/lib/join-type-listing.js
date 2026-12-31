// @ts-check
/**
 * Module:   join-type-listing
 * Purpose:  The listed businesses of a /join/for/<type> page, and whether the
 *           page is offered to search engines. One rule for the page's own
 *           robots tag and for the sitemap, so a noindex page is never listed.
 * Touches:  GET /categories and GET /producers (public, cached reads).
 * Does NOT: hold the types (lib/join-types.js) or draw the logo row
 *           (components/join/RecentBusinesses.jsx).
 * Related:  app/[locale]/join/for/[type]/page.js · app/sitemap.js
 * History:  MEH-4735 (creation: /join/for/bakery was noindex and in the sitemap).
 */
import { RECENT_MIN, fetchStripOrNull } from "@/components/join/RecentBusinesses";
import { joinTypeQuery } from "@/lib/join-types";
import { fetchLandingCategories } from "@/lib/landing-listing";

/**
 * The type's listed businesses; null when the read failed.
 * @param {import("@/lib/join-types").JOIN_TYPES[number]} entry
 * @param {{ signal?: AbortSignal }} [options] the caller's own time limit
 */
export async function typeBusinessesOrNull(entry, options) {
  try {
    const query = joinTypeQuery(entry, await fetchLandingCategories(options));
    return query ? await fetchStripOrNull(query, options) : [];
  } catch {
    // the strip is left out of the page; its read reported its own failure through serverFetch
    return null;
  }
}

/**
 * A type with fewer than RECENT_MIN listed businesses stays out of search
 * results until it has some to show. Only a known count decides: a failed
 * read keeps the page indexable (one API blip must not drop it, MEH-1754).
 * @param {import("@/lib/join-types").JOIN_TYPES[number]} entry
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function isJoinTypeIndexable(entry, options) {
  const listed = await typeBusinessesOrNull(entry, options);
  return listed === null || listed.length >= RECENT_MIN;
}
