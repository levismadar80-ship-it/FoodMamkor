// @ts-check
"use client";
/**
 * Module:   HomeFeaturedForPlace
 * Purpose:  The home «היכרות» block, with a business the visitor can get food
 *           from. A known city: one that delivers to it or has pickup there.
 *           «קרוב אליי»: one near her with pickup near, or that delivers
 *           everywhere. Neither, or none found: the weekly pick the server
 *           made, the same for everyone.
 * Touches:  GET /producers (delivery_city + pickup_points, which the API
 *           reads as «delivers there OR pickup there»; or lat/lng/radius_km),
 *           only when a place is known, then GET /producers/{id} for the
 *           products of a business the server did not pick.
 * Does NOT: ask for a location, guess one from the IP, or follow the grid's
 *           category and attribute filters (the band used to, and vanished
 *           when they matched nothing).
 * Related:  lib/featured-producer.js (the pick) · home/HomeStaticBlocks.jsx
 *           (HomeFeaturedProducer, the look)
 * History:  22/12/2026 (creation, Sapir's decision card)
 */

import api from "@/lib/api";
import { reachesPlace, selectFeaturedProducer } from "@/lib/featured-producer";
import { pickFeaturedProducts } from "@/lib/featured-products";
import { ProducersFeedSchema } from "@/lib/schemas";
import { useApi } from "@/lib/use-api";
import { HomeFeaturedProducer } from "./HomeStaticBlocks";

const NEAR_RADIUS_KM = 30;

/**
 * The business to show for a place, products included, or null when nobody
 * reaches it. Business and products land in one answer: a business shown before
 * its products had to hold their place, and that place closed when it had none
 * with a photo, 207px of the page with it (23/12/2026).
 * @param {unknown} data a GET /producers answer
 * @param {{ city: string|null, geo: {lat: number, lng: number}|null, radiusKm: number }} place
 * @param {any} featured the server's pick, which already came with its products
 */
async function businessForPlace(data, place, featured) {
  const parsed = ProducersFeedSchema.safeParse(data);
  const reachable = (parsed.success ? parsed.data : []).filter((/** @type {any} */ row) => reachesPlace(row, place));
  if (reachable.length === 0) return null;
  const matched = selectFeaturedProducer(reachable, undefined, place.geo ? null : place.city);
  if (!matched) return null;
  // Already on screen: what the server sent stays, a failed read included.
  if (matched.id === featured.id) return { ...matched, products: featured.products };
  // No answer for the products: the band shows without the row.
  const products = await api.get(`/producers/${matched.id}`).then((res) => pickFeaturedProducts(res.data), () => []);
  return { ...matched, products };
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
    transform: (rows) => businessForPlace(rows, { city, geo, radiusKm: NEAR_RADIUS_KM }, featured),
    view: "featured-for-place",
    // Another city: the last business stays until the new answer, so the band
    // does not jump back to the weekly pick in between.
    keepPreviousData: true,
  });
  // First read on its way, it failed, or nobody reaches her: the pick for everyone.
  const shown = (known && !error && data) || featured;
  // A key per business: a failed photo or logo never carries over to the next.
  return <HomeFeaturedProducer key={shown?.id} featured={shown} />;
}
