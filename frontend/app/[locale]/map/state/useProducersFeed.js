// @ts-check
import { useEffect, useRef, useState } from "react";
import { useShownAgain } from "@/lib/route-memory"; // MEH-2863
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { ProducersFeedSchema } from "@/lib/schemas";
import { discoveryApiScope, readDiscoveryScope } from "@/lib/filter-url";

// MEH-4694: GET /producers answers 100 rows a page (limit le=100) and names the
// next page in X-Next-Cursor. The map holds the whole feed client-side (list,
// pins, chip gates, the restored selection), so it walks every page, and only
// a COMPLETE walk is ever handed on:
// - a walk that `shouldStop` ends (a newer load owns the list, or the page is
//   gone) rejects with FeedWalkStopped, which the callers drop silently;
// - a cursor that repeats, or one still there after MAX_FEED_PAGES, rejects
//   with FeedIncompleteError, so the caller shows its error state instead of a
//   partial list that would hide businesses and erase a saved selection;
// - callers validate every page row before keeping the first valid row per id;
// - a non-list page is handed on as is, and the schema check in the caller
//   turns it into the existing error state.
export const MAX_FEED_PAGES = 50;
export class FeedWalkStopped extends Error {}
export class FeedIncompleteError extends Error {}
export async function getAllProducerPages(params = {}, shouldStop = () => false) {
  const first = await api.get("/producers", { params });
  if (!Array.isArray(first.data)) return first;
  const rows = [...first.data];
  const seenCursors = new Set();
  let cursor = first.headers?.["x-next-cursor"];
  for (let page = 1; cursor; page += 1) {
    if (shouldStop()) throw new FeedWalkStopped("superseded");
    if (page >= MAX_FEED_PAGES || seenCursors.has(cursor)) {
      throw new FeedIncompleteError(`producers feed incomplete after ${page} pages`);
    }
    seenCursors.add(cursor);
    const next = await api.get("/producers", { params: { ...params, cursor } });
    if (!Array.isArray(next.data)) return next;
    rows.push(...next.data);
    cursor = next.headers?.["x-next-cursor"];
  }
  if (shouldStop()) throw new FeedWalkStopped("superseded");
  return { ...first, data: rows };
}

/** Keep the first valid row in its original order when cursor pages overlap. */
function uniqueProducerRows(rows) {
  const seenIds = new Set();
  return rows.filter((row) => {
    const key = String(row.id);
    if (seenIds.has(key)) return false;
    seenIds.add(key);
    return true;
  });
}

/**
 * Owns the /map page's network feed: the producer list, the category
 * list, and the loadProducers helper that refetches with chip params.
 *
 * Verbatim extraction from MapClient.jsx:39-40 (state),
 * :129-133 (initial fetch effect that hydrates both producers and
 * categories), :217-227 (loadProducers helper with toast on error).
 *
 * The geo-search refetch in handleSearchThisArea (useMapSync) goes
 * through loadArea below, not loadProducers: it never re-arms the
 * loading flag (MAP-16), but it takes the same latest-wins ticket,
 * the same schema check and the same failure path (MEH-3198). The
 * degenerate-bounds guard (toast.info, no fetch) stays in useMapSync.
 */
/** An axios failure with no HTTP answer (network down, or a request the
 *  browser cancelled). A malformed payload or an HTTP error is never one. */
function isNetworkError(reason) {
  return Boolean(reason && typeof reason === "object" && reason.isAxiosError && !reason.response);
}

export function useProducersFeed({ readInitialParams = null } = {}) {
  const t = useTranslations();
  const [allProducers, setAllProducers] = useState([]);
  const [categories, setCategories] = useState([]);
  // Which answer the list shows. The card list uses it as its key, so a new
  // answer is drawn as a new list. A filter's answer often lands more than
  // half a second after the tap; with the old rows kept, they slid to new
  // places under the reader and counted as layout shift (0.236 on /map).
  const [listVersion, setListVersion] = useState(0);
  // MEH-1054 (MAP-16): additive loading flag so the bottom sheet can render
  // a skeleton instead of flashing "0 businesses" on first paint. Starts
  // true — the mount effect fires loadProducers immediately. NOTE: the
  // geo-search refetch (loadArea, documented above) deliberately never SETS
  // this flag — MAP-16 covers the initial-load flicker, not area re-queries
  // over an already-drawn list. It only clears it as the newest call.
  const [loading, setLoading] = useState(true);
  // MEH-2170: the mount catalog, captured ONCE from the first fetch — the
  // only request that is both unfiltered and not viewport-bounded. Never
  // overwritten by a toggle reload (loadProducers with chip params) or by the
  // geo-search refetch in useMapSync (which bypasses loadProducers anyway).
  // null until that first fetch resolves; consumers treat null as "unknown"
  // and gate nothing. See lib/map-chips.js visibleMapToggleChips.
  const [catalogSnapshot, setCatalogSnapshot] = useState(null);
  // true until the mount fetch answers — success, malformed or network
  // failure alike — so the chip gates can tell "not yet" from "failed".
  const [snapshotPending, setSnapshotPending] = useState(true);
  // MEH-3198: the newest list load failed (network or malformed). The list
  // shows an error with «נסו שוב» instead of "no businesses found", which
  // would read as "there are none". Cleared by the next successful load.
  const [loadError, setLoadError] = useState(false);
  // MEH-3198: the newest list call (chip load or area search), so «נסו שוב»
  // repeats exactly it.
  const lastLoad = useRef(() => loadProducers({}));

  // MEH-3908: true from `beforeunload` / `pagehide` (WebKit can skip
  // beforeunload on a phone) until the page is live again. While
  // the browser leaves the page it cancels the request in flight; WebKit
  // reports that as axios "Network Error". That is not a failed load: the
  // user is already gone, so no log, no toast, no error state. Cleared by
  // `pageshow` and by the next request, so a cancelled navigation (a
  // download link, a declined prompt) leaves real failures reported.
  const leavingPage = useRef(false);
  const shownAgain = useShownAgain(); // MEH-2863
  // MEH-3908: after an in-app route change the hook is gone but its request
  // still answers; a failure then must not toast on the next page.
  const unmounted = useRef(false);

  // MEH-779: a malformed payload degrades to the same state as a network
  // failure — empty list + toast — so the map never crashes on bad data.
  const showLoadFailure = () => {
    setAllProducers([]);
    setLoadError(true);
  };
  const reportLoadFailure = (reason) => {
    console.error("[search-this-area] GET /producers failed:", reason);
    showToast.error(t("map.errors.load_failed"));
  };
  // MEH-3908 (13/12): WebKit can hand us the cancelled request's "Network
  // Error" before `beforeunload` / `pagehide` has set the flag (seen on the
  // blocking iPhone run, auth.spec «/he», run 49130231654). So for a network
  // error the list's error state is set at once (a page that is going away
  // never shows it), but the log and the toast wait one short beat and read
  // the flags again: a page that is going away never gets that beat (its
  // timers die with it), or it has set `leavingPage` by then. HTTP errors and
  // malformed payloads are not network errors and are reported at once.
  const NETWORK_ERROR_GRACE_MS = 150;
  const handleLoadFailure = (reason, isLatest = () => true) => {
    if (unmounted.current) return;
    if (!isNetworkError(reason)) {
      showLoadFailure();
      reportLoadFailure(reason);
      return;
    }
    if (leavingPage.current) return;
    showLoadFailure();
    setTimeout(() => {
      if (unmounted.current || leavingPage.current || !isLatest()) return;
      reportLoadFailure(reason);
    }, NETWORK_ERROR_GRACE_MS);
  };

  // MEH-2049: latest-wins. Every call takes a number; a response that is not
  // the newest call's is dropped — no list, loading or error update — so an
  // older, slower request (the mount load racing the catalog-arrival load in
  // useMapFilters, or two fast chip taps) can never overwrite a newer one. The snapshot capture is
  // exempt: it is not the list, and it is only ever asked for once.
  const latestRequest = useRef(0);

  const loadProducers = (params = {}, { snapshot = false, then = null } = {}) => {
    const requestId = ++latestRequest.current;
    leavingPage.current = false;
    if (!then) lastLoad.current = () => loadProducers(params);
    const isLatest = () => requestId === latestRequest.current;
    setLoading(true);
    // The snapshot feeds the chip gates whatever list load comes after it, so
    // only leaving the page stops its walk; any other walk also stops when a
    // newer load replaces it.
    const shouldStop = snapshot
      ? () => unmounted.current
      : () => unmounted.current || !isLatest();
    getAllProducerPages(params, shouldStop)
      .then((r) => {
        // Rule-19 belt-and-braces on the response side: validate the shape
        // before it reaches marker creation / the feed list.
        const parsed = ProducersFeedSchema.safeParse(r.data);
        if (snapshot) setSnapshotPending(false);
        if (!parsed.success) {
          if (!isLatest()) return;
          handleLoadFailure(parsed.error.issues);
          // MEH-2598: a failed snapshot must not swallow the filtered load.
          then?.();
          return;
        }
        // MEH-2170: only the mount call asks for the snapshot; a failed or
        // malformed first load leaves it null (no gating), by design.
        if (snapshot) setCatalogSnapshot(uniqueProducerRows(parsed.data));
        // MEH-2049: a newer load owns the list (and, if this was the snapshot,
        // supersedes its chained `then` — that newer load already carries the
        // filters).
        if (!isLatest()) return;
        // MEH-2598: a deep link with filters (`then`) — the unfiltered snapshot
        // still feeds the chip gates, but the LIST is the filtered fetch, run
        // after it rather than beside it so a slower snapshot response can
        // never overwrite the filtered one.
        if (then) {
          then();
          return;
        }
        setAllProducers(uniqueProducerRows(parsed.data));
        setListVersion((n) => n + 1);
        setLoadError(false);
      })
      .catch((reason) => {
        if (snapshot) setSnapshotPending(false);
        // A stopped walk is not a failure: a newer load owns the list.
        if (reason instanceof FeedWalkStopped) return;
        if (!isLatest()) return;
        handleLoadFailure(reason, isLatest);
        // MEH-3908: leaving the page — the chained load would only be
        // cancelled too, and it would clear the leaving flag.
        if (leavingPage.current && isNetworkError(reason)) return;
        // MEH-2598: a failed snapshot must not swallow the filtered load.
        then?.();
      })
      // MEH-1054: every terminal path (data / malformed / network error)
      // clears loading — the failure states already render their own UX
      // (empty list + toast), the skeleton must not stick over them.
      .finally(() => {
        // MEH-2598: a chained filtered load owns the flag from here — it is
        // the newer call, so this one is no longer the latest.
        // MEH-2049: likewise any newer call; only the latest clears the flag.
        if (isLatest()) setLoading(false);
      });
  };

  // MEH-3198: «חפשו באזור זה» (useMapSync). Takes a ticket like
  // loadProducers, so an older area search can't overwrite a newer load's
  // rows or error, and a newer area search supersedes an older chip load.
  // It does not set `loading` (MAP-16: an area re-query over a drawn list
  // shows no skeleton), but as the newest call it clears it, or a chip load
  // it superseded would leave the skeleton on.
  const loadArea = (params) => {
    const requestId = ++latestRequest.current;
    leavingPage.current = false;
    lastLoad.current = () => loadArea(params);
    const isLatest = () => requestId === latestRequest.current;
    getAllProducerPages(params, () => unmounted.current || !isLatest())
      .then((r) => {
        if (!isLatest()) return;
        const parsed = ProducersFeedSchema.safeParse(r.data);
        if (!parsed.success) {
          handleLoadFailure(parsed.error.issues);
          return;
        }
        setAllProducers(uniqueProducerRows(parsed.data));
        setListVersion((n) => n + 1);
        setLoadError(false);
      })
      .catch((reason) => {
        if (reason instanceof FeedWalkStopped) return;
        if (isLatest()) handleLoadFailure(reason, isLatest);
      })
      .finally(() => {
        if (isLatest()) setLoading(false);
      });
  };

  useEffect(() => {
    const leave = () => {
      leavingPage.current = true;
    };
    const back = () => {
      leavingPage.current = false;
    };
    unmounted.current = false;
    window.addEventListener("beforeunload", leave);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    return () => {
      unmounted.current = true;
      window.removeEventListener("beforeunload", leave);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
    };
  }, []);

  useEffect(() => {
    // MEH-2863: /map kept alive and shown again (Back from a business page):
    // the list and the snapshot are still here, so no new load and no
    // skeleton over the list she left. Only when a list is really held: a
    // first load that failed (or was dropped while hidden) loads again.
    if (shownAgain("mount") && allProducers.length > 0 && !loadError) {
      if (!categories.length) api.get("/categories").then((r) => setCategories(r.data)).catch(() => { /* the category chips stay empty; lib/api.js reported a 5xx or a lost answer to Sentry */ });
      return;
    }
    // MEH-2598: /map?has_delivery=1… (from the list's «הצגה במפה») — the
    // snapshot stays unfiltered; the filtered list follows it. Read from
    // window.location on mount (client only), not from the server page's
    // searchParams, so /map stays a static route.
    const initialParams = { ...(readInitialParams ? readInitialParams() : null) };
    // MEH-2049: + the city /map wrote to its own URL (lib/filter-url — the
    // same reader useMapFilters hydrates the field from), mapped exactly as
    // useMapFilters.buildParams maps it (one helper, discoveryApiScope in lib/filter-url).
    // A URL CATEGORY is not read here: chip keys become ids only once
    // /categories answers, and that load is useMapFilters' (its catalog-arrival
    // effect), built from the state at that moment — so a chip tapped in
    // between is in it, not overwritten by mount-time params.
    if (typeof window !== "undefined") {
      Object.assign(initialParams, discoveryApiScope(readDiscoveryScope(new URLSearchParams(window.location.search), { nearby: true })));
    }
    api.get("/categories").then((r) => setCategories(r.data)).catch(() => { /* the category chips stay empty; lib/api.js reported a 5xx or a lost answer to Sentry */ });
    const hasInitial = Object.keys(initialParams).length > 0;
    loadProducers(
      {},
      {
        snapshot: true,
        then: hasInitial ? () => loadProducers(initialParams) : null,
      },
    );
    // Mount only: the first load of /map. Running it again (a new
    // `loadProducers` each render, or the reader) would fetch the snapshot again.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only first load (MEH-2598/2049)
  }, []);

  return {
    allProducers,
    setAllProducers,
    listVersion,
    categories,
    loadProducers,
    loadArea,
    loading,
    catalogSnapshot,
    snapshotPending,
    loadError,
    // MEH-3198: «נסו שוב» repeats the newest list call, area search included.
    retry: () => lastLoad.current(),
  };
}
