// @ts-check
"use client";
/**
 * Module:   HomeFeaturedForPlace
 * Purpose:  The home «היכרות» band, with a business the visitor can get food
 *           from. A known city: one that delivers to it or has pickup there.
 *           «קרוב אליי»: one near her with pickup near, or that delivers
 *           everywhere. Neither, or none found: the weekly pick the server
 *           made, the same for everyone.
 * Touches:  GET /producers (delivery_city + pickup_points, which the API
 *           reads as «delivers there OR pickup there»; or lat/lng/radius_km),
 *           only when a place is known.
 * Does NOT: ask for a location, guess one from the IP, or follow the grid's
 *           category and attribute filters (the band used to, and vanished
 *           when they matched nothing).
 * Related:  lib/featured-producer.js (the pick) · home/HomeStaticBlocks.jsx
 *           (HomeFeaturedProducer, the band)
 * History:  22/12/2026 (creation, Sapir's decision card)
 */

import { reachesPlace, selectFeaturedProducer } from "@/lib/featured-producer";
import { ProducersFeedSchema } from "@/lib/schemas";
import { useApi } from "@/lib/use-api";
import { HomeFeaturedProducer } from "./HomeStaticBlocks";

const NEAR_RADIUS_KM = 30;

/** @param {unknown} data @returns {any[]} */
function feedRows(data) {
  const parsed = ProducersFeedSchema.safeParse(data);
  return parsed.success ? parsed.data : [];
}

/**
 * @param {{ featured?: any, city?: string|null, geo?: {lat: number, lng: number}|null }} props
 *   featured = the pick for everyone; geo wins over city, as in the grid.
 */
export default function HomeFeaturedForPlace({ featured, city = null, geo = null }) {
  const known = Boolean(featured && (geo || city));
  const { data, error } = useApi("/producers", {
    enabled: known,
    params: geo
      ? { lat: geo.lat, lng: geo.lng, radius_km: NEAR_RADIUS_KM }
      : { delivery_city: city, pickup_points: true },
    transform: feedRows,
    view: "featured-feed",
    // Another city: the last business stays until the new answer, so the band
    // does not jump back to the weekly pick in between.
    keepPreviousData: true,
  });
  const place = { city, geo, radiusKm: NEAR_RADIUS_KM };
  // First read on its way, or it failed: the pick for everyone.
  const rows = known && !error ? (data ?? []) : [];
  const reachable = rows.filter((/** @type {any} */ row) => reachesPlace(row, place));
  // Not called with no rows: the weekly pick reads the clock, and a clock read
  // while the page is prerendered fails the build (Cache Components).
  const matched = reachable.length > 0 ? selectFeaturedProducer(reachable, undefined, geo ? null : city) : null;
  // The same business as the server's pick keeps the products it came with.
  const products = matched?.id === featured?.id ? featured?.products : undefined;
  const shown = matched ? { ...matched, products } : featured;
  // A key per business: a failed photo or logo never carries over to the next.
  return <HomeFeaturedProducer key={shown?.id} featured={shown} />;
}
