// @ts-check
"use client";
/**
 * Module:   HomeFeaturedForPlace
 * Purpose:  The home «היכרות» band, with a business the visitor can get food
 *           from. A known city: one that delivers to it or has pickup there.
 *           «קרוב אליי»: one near her. Neither, or none found: the weekly pick
 *           the server made, the same for everyone.
 * Touches:  GET /producers (near_city, or lat/lng/radius_km), only when a
 *           place is known.
 * Does NOT: ask for a location, guess one from the IP, or follow the grid's
 *           category and attribute filters (the band used to, and vanished
 *           when they matched nothing).
 * Related:  lib/featured-producer.js (the pick) · home/HomeStaticBlocks.jsx
 *           (HomeFeaturedProducer, the band)
 * History:  22/12/2026 (creation, Sapir's decision card)
 */

import { canHandOver, selectFeaturedProducer } from "@/lib/featured-producer";
import { ProducersFeedSchema } from "@/lib/schemas";
import { useApi } from "@/lib/use-api";
import { HomeFeaturedProducer } from "./HomeStaticBlocks";

const NEAR_RADIUS_KM = 30;

/** @param {unknown} data @returns {any[]} rows she can get food from */
function reachableRows(data) {
  const parsed = ProducersFeedSchema.safeParse(data);
  return parsed.success ? parsed.data.filter(canHandOver) : [];
}

/**
 * @param {{ featured?: any, city?: string|null, geo?: {lat: number, lng: number}|null }} props
 *   featured = the pick for everyone; geo wins over city, as in the grid.
 */
export default function HomeFeaturedForPlace({ featured, city = null, geo = null }) {
  const near = geo
    ? { lat: geo.lat, lng: geo.lng, radius_km: NEAR_RADIUS_KM }
    : { near_city: city };
  const { data } = useApi("/producers", {
    enabled: Boolean(featured && (geo || city)),
    params: near,
    transform: reachableRows,
    view: "featured-reachable",
  });
  // While the read is on its way, or when it failed: the pick for everyone.
  const matched = data ? selectFeaturedProducer(data, undefined, geo ? null : city) : null;
  const shown = matched ?? featured;
  // A key per business: a failed photo or logo never carries over to the next.
  return <HomeFeaturedProducer key={shown?.id} featured={shown} />;
}
