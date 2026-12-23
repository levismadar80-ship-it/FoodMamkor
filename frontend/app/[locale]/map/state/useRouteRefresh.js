// @ts-check
"use client";

/**
 * Module:   useRouteRefresh
 * Purpose:  A visit route read from the browser's storage can be days old
 *           (MEH-4784). Each business in it is read once from the server: its
 *           hours, name and place are updated. A stop with no place to drive to
 *           any more (the business left the site, the stand closed, the address
 *           is now shown only roughly) leaves the route, and a message says so.
 * Does NOT: touch a stop added in this page load (it carries `live`), or drop
 *           a stop because the network failed: only a 404 / 410 is «gone».
 * Related:  lib/visit-route.js; lib/use-home-page.js (the same public read for
 *           recently viewed businesses).
 * History:  MEH-4784 (creation).
 */
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { ProducerDetailSchema } from "@/lib/schemas";
import { showToast } from "@/lib/toast";
import { getRouteStops, removeRouteStop, updateRouteStop } from "@/lib/visit-route";

const GONE = new Set([404, 410]);

/** @typedef {import("@/lib/visit-route").RouteStop} RouteStop */

/** Reads on their way: the phone and the desktop map both mount the route. @type {Map<string, Promise<any>>} */
const reading = new Map();

/** @param {string} id */
function readRouteBusiness(id) {
  const now = reading.get(id) ?? readBusiness(id).finally(() => reading.delete(id));
  reading.set(id, now);
  return now;
}

/**
 * The business, `null` when it left the site, `undefined` when not known.
 * The public view even for an owner or admin: a hidden page is no stop.
 * @param {string} id
 */
async function readBusiness(id) {
  try {
    const { data } = await api.get(`/producers/${id}`, /** @type {any} */ ({ _noAuth: true, skipAuthRefresh: true }));
    const parsed = ProducerDetailSchema.safeParse(data);
    return parsed.success ? parsed.data : undefined;
  } catch (/** @type {any} */ err) {
    return GONE.has(err?.response?.status) ? null : undefined;
  }
}

/**
 * The same stop from the business as it is now, or null when it has none.
 * A main place that moved is followed; a stand or pickup point is not
 * replaced by another one.
 * @param {RouteStop} stop @param {any} producer
 * @param {(producer: any, location: any) => RouteStop | null} stopFor
 */
export function freshStop(stop, producer, stopFor) {
  const same = (producer.locations ?? []).find(
    (/** @type {any} */ l) => Number(l.lat) === stop.lat && Number(l.lng) === stop.lng,
  );
  if (same) return stopFor(producer, same);
  if (!stop.main) return null;
  const moved = stopFor(producer, null);
  return moved?.main ? moved : null;
}

/**
 * @param {RouteStop[]} stops
 * @param {(producer: any, location: any) => RouteStop | null} stopFor
 */
export default function useRouteRefresh(stops, stopFor) {
  const t = useTranslations("map.route");
  /** Stops already asked for by this mount: a failed read is not retried in a loop. */
  const asked = useRef(new Set());

  useEffect(() => {
    const stale = stops.filter((s) => !s.live && !asked.current.has(s.key));
    for (const s of stale) asked.current.add(s.key);
    for (const id of new Set(stale.map((s) => s.producerId))) {
      readRouteBusiness(id).then((producer) => {
        if (producer === undefined) return;
        for (const stop of stale.filter((s) => s.producerId === id)) {
          const fresh = producer && freshStop(stop, producer, stopFor);
          if (fresh) {
            updateRouteStop(stop.key, fresh);
          } else if (getRouteStops().some((s) => s.key === stop.key)) {
            removeRouteStop(stop.key);
            showToast.info(t("gone", { name: stop.name }));
          }
        }
      });
    }
  }, [stops, stopFor, t]);
}
