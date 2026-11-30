// @ts-check
"use client";

/**
 * Module:   use-hub-nav-gate
 * Purpose:  MEH-2858 — decide whether the footer's «קבוצות רכישה» / «סלי
 *           הפתעה» links appear. Each appears only while its hub has at least
 *           one public item, so no list on the site is an orphan and no link
 *           lands on an empty page.
 * Does NOT: render anything, and does NOT gate the routes themselves — a
 *           reader who arrives by link still gets the page and its empty state.
 *           Events and experiences keep their own hooks
 *           (lib/use-events-nav-gate.js, lib/use-experiences-nav-gate.js):
 *           different endpoints, and experiences has a threshold of 3.
 * Related:  backend/app/routers/group_buys.py (`GET /group-buys`, open by
 *           default — the list /group-buys shows) and rescue.py
 *           (`GET /rescue/offers`, today's bags with stock; 404 while the
 *           pilot is off); lib/listing-supply.js (the same hubs, server side,
 *           for the sitemap); components/Footer.jsx (the consumer).
 *
 * One hook for both hubs because the two differ only in endpoint and flag;
 * two copies of cache-plus-fetch would be two owners of one shape.
 */

import { useEffect, useLayoutEffect, useState } from "react";
import { z } from "zod";

import api from "@/lib/api";
import { initialGateState, useServerNavSupply } from "@/lib/nav-supply-context";

// REUSES: lib/rescue.js rescueBagsEnabled() — read inline so the footer (on
// every page) does not pull lib/rescue.js and its generated schemas into the
// shared bundle. Build-time constant; "true" only, as there.
const rescueOn = () => process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED === "true";

const HOUR_MS = 60 * 60 * 1000;
const RESCUE_TTL_MS = 10 * 60 * 1000;

// ttlMs: group buys run for days, so an hour-old answer is still right. Rescue
// bags are today's, and a pickup window closes within the evening — a "yes"
// cached at 19:50 must not still offer the link at 20:45.
const HUB_NAV_GATES = Object.freeze({
  groupBuys: { endpoint: "/group-buys", cacheKey: "meh_group_buys_any", ttlMs: HOUR_MS, enabled: () => true },
  rescue: { endpoint: "/rescue/offers", cacheKey: "meh_rescue_offers_any", ttlMs: RESCUE_TTL_MS, enabled: rescueOn },
});

// Rule 19: validate before consuming. Only the length matters here.
const ListSchema = z.array(z.unknown());

// REUSES: lib/use-favorite-producers.js:15 — layout effect in the browser,
// plain effect on the server (where React 18 warns about layout effects).
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function readCache(key, ttlMs) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- nav-link cache, read in a layout effect before the first paint (MEH-2965)
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.any !== "boolean" || typeof parsed?.at !== "number") return null;
    if (Date.now() - parsed.at > ttlMs) return null;
    return parsed.any;
  } catch {
    return null;
  }
}

function writeCache(key, any) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ any, at: Date.now() }));
  } catch {
    // Caching is an optimisation. Failing to cache is not failing.
  }
}

// MEH-3125: once a hub's link has been shown in this page's lifetime it stays
// shown until a full reload. Rescue bags sell out within the evening; without
// this the «הזדמנויות» nav tab (and the tab row's sibling tab) would appear and
// vanish between two client navigations of the same visit. A reader who taps
// it after the supply ran out gets the page's empty state (MEH-3117), which
// says how to hear about the next one. Module state, so a reload clears it.
const seenThisVisit = new Set();

// MEH-2965: one request per hub per page load, however many consumers mount
// (Header, Footer, BottomNav and ListingHubTabs can all ask in one commit).
// Shared while in flight, dropped when settled; the session cache owns the
// rest. Resolves to the answer, or null when there is none to give.
const inFlight = new Map();
/** Test seam: forget a request still in flight (a suite's never-settling stub
 *  would otherwise answer every later case in the same module instance), and
 *  what this page lifetime has already shown (MEH-3125, above). */
export function resetHubNavGateRequests() {
  inFlight.clear();
  seenThisVisit.clear();
}
function loadAny(gate) {
  if (!inFlight.has(gate.cacheKey)) {
    inFlight.set(
      gate.cacheKey,
      api
        .get(gate.endpoint)
        .then((res) => {
          const parsed = ListSchema.safeParse(res?.data);
          if (!parsed.success) return null; // stays hidden
          const any = parsed.data.length > 0;
          writeCache(gate.cacheKey, any);
          return any;
        })
        // Deliberately silent — a hidden nav link is not a user-facing error.
        .catch(() => null)
        .finally(() => {
          inFlight.delete(gate.cacheKey);
        }),
    );
  }
  return inFlight.get(gate.cacheKey);
}

/**
 * @param {"groupBuys" | "rescue"} hub
 * @returns {boolean} whether the nav should show that hub's link (Footer, the
 * hub tab row, and the Header's and BottomNav's hub link).
 * FAIL-CLOSED like the events/experiences gates: starts false (no hydration
 * flash), stays false on any error, 404 or malformed body, and ignores a
 * response that arrives after unmount. A pilot that is off asks nothing.
 */
export function useHubNavGate(hub) {
  return useHubNavGateState(hub).visible;
}

/**
 * @param {"groupBuys" | "rescue"} hub
 * @returns {{ visible: boolean, settled: boolean }}
 * MEH-3809: `settled` is true once the answer is known (cache, response, or a
 * failure, which stays hidden). The Header holds the link's place while it is
 * not, so a link arriving late does not wrap the row and push the page down.
 */
export function useHubNavGateState(hub) {
  // MEH-4060: the server's answer is the first frame. For group buys it is
  // also the last word (they run for days, and the page is re-rendered hourly).
  // For rescue a «no» is only the opening guess: the bags are today's, so the
  // browser still reads for itself below and adds the link if one was posted.
  // A stale «yes» is left alone, as MEH-3125 already decided for a visit.
  const server = useServerNavSupply(hub);
  const [state, setState] = useState(() => initialGateState(server));

  // MEH-3049: a LAYOUT effect, so a cached answer lands before the browser
  // paints. Every hub tab is its own route, so ListingHubTabs mounts fresh on
  // each switch; with a passive effect the first frame drew the row without
  // «סלי הפתעה» / «קבוצות רכישה» and the next one added it — the row jumped
  // on every tab change (measured on staging 13/11, CLS 0.049). The initial
  // state stays false, so the server HTML and hydration still agree.
  useIsomorphicLayoutEffect(() => {
    const gate = HUB_NAV_GATES[hub];
    if (!gate || !gate.enabled()) {
      setState({ visible: false, settled: true });
      return undefined;
    }
    let alive = true;

    if (server === true) seenThisVisit.add(gate.cacheKey);
    if (seenThisVisit.has(gate.cacheKey)) {
      setState({ visible: true, settled: true });
      return undefined;
    }
    // A server «no» for group buys is the answer. For rescue it is not: a bag
    // posted since the page was rendered must still bring the link.
    if (server !== null && hub !== "rescue") return undefined;

    const cached = readCache(gate.cacheKey, gate.ttlMs);
    if (cached !== null) {
      if (cached) seenThisVisit.add(gate.cacheKey);
      setState({ visible: cached, settled: true });
      return () => {
        alive = false;
      };
    }

    loadAny(gate).then((any) => {
      if (any) seenThisVisit.add(gate.cacheKey);
      if (alive) setState({ visible: any === true, settled: true });
    });

    return () => {
      alive = false;
    };
  }, [hub, server]);

  return state;
}
