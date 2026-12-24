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
 */
export async function typeBusinessesOrNull(entry) {
  try {
    const query = joinTypeQuery(entry, await fetchLandingCategories());
    return query ? await fetchStripOrNull(query, entry.leads) : [];
  } catch {
    return null;
  }
}

const PHOTO_COUNT = 3;

/**
 * What a type page shows of its businesses: three with a photo of their own,
 * else the logo row, else nothing.
 * @param {Awaited<ReturnType<typeof fetchStripOrNull>>} listed
 */
export function typeShowcase(listed) {
  const rows = listed ?? [];
  const photos = rows.filter((biz) => biz.photo).slice(0, PHOTO_COUNT);
  if (photos.length === PHOTO_COUNT) return { photos, logos: [] };
  const logos = rows.filter((biz) => biz.logo_url);
  return { photos: [], logos: logos.length >= RECENT_MIN ? logos : [] };
}

/**
 * A type with too few listed businesses to show stays out of search results
 * until it has some. Only a known count decides: a failed read keeps the page
 * indexable (one API blip must not drop it, MEH-1754).
 * @param {import("@/lib/join-types").JOIN_TYPES[number]} entry
 */
export async function isJoinTypeIndexable(entry) {
  const listed = await typeBusinessesOrNull(entry);
  if (listed === null) return true;
  const { photos, logos } = typeShowcase(listed);
  return photos.length + logos.length > 0;
}
