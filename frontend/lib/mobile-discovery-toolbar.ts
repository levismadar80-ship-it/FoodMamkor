"use client";

/**
 * Purpose: How a page hands its search, filter and location actions to the shared mobile header.
 */
import type { ReactNode } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

type ScopedSearch = (actions: { close: () => void; searchSite: (query: string) => void }) => ReactNode;

type Toolbar = {
  route: string;
  scopeLabel?: string;
  locationLabel?: string;
  onLocation?: () => void;
  /** The city of an earlier visit, offered in the header's city button. */
  filterLabel?: string;
  open?: boolean;
  onOpen?: () => void;
  /** No «סינון» right now, but its place in the header stays, so the row does not move. */
  keepFilterSlot?: boolean;
  searchQuery?: string;
  mapHref?: string;
  searchLabel?: string;
  scopedSearch?: ScopedSearch;
  askBusiness?: (from: "header") => void;
  onSearch?: (query: string) => void;
  count?: number;
  panelId?: string;
  enabled?: boolean;
  /** A hand on its way to «סינון»: a stable function that asks for the panel's data early. */
  onFilterIntent?: () => void;
};

const entries = new Map<string, { owner: object; data: Toolbar }>();
/** A tap on the header's area button that came before the route's page
 * registered its action (the header hydrates first). The page runs it once
 * it registers, so the tap is not lost. Kept briefly: a request older than
 * PENDING_MS is dropped, not replayed on a later visit (MEH-3080). */
const PENDING_MS = 5_000;
/** A whole page may have to arrive first, on a slow network too. */
const ARRIVAL_MS = 20_000;
const pendingLocation = new Map<string, number>();

/** The header's area button: run the route's action, or keep the request
 * until the page registers one. */
export function requestDiscoveryLocation(route: string) {
  const action = entries.get(route)?.data.onLocation;
  if (action) action();
  else pendingLocation.set(route, Date.now());
}

/** «סינון» pressed on a page with no filters of its own (a category page): the
 * list it goes to opens its panel (MEH-4821). */
const pendingFilters = new Map<string, number>();
export function openFiltersOnArrival(route: string) {
  pendingFilters.set(route, Date.now());
}
/** On the list: opens the panel once its first answer is on screen. Not before:
 * the page can be hidden while it arrives, and a panel whose page is hidden
 * closes itself (FilterSheet.jsx). */
export function useFiltersOnArrival(route: string, ready: boolean, openPanel: () => void) {
  const run = useRef(openPanel);
  useLayoutEffect(() => { run.current = openPanel; }, [openPanel]);
  useEffect(() => {
    const asked = pendingFilters.get(route);
    if (!ready || asked === undefined) return;
    pendingFilters.delete(route);
    if (Date.now() - asked <= ARRIVAL_MS) run.current();
  }, [route, ready]);
}

/** The same for an order picked on such a page: the list applies it once it is
 * there, as if picked on it, so «מרחק» can ask for a place (MEH-4821). */
const pendingSort = new Map<string, { sort: string; at: number }>();
export function sortOnArrival(route: string, sort: string) {
  pendingSort.set(route, { sort, at: Date.now() });
}
export function useSortOnArrival(route: string, ready: boolean, apply: (sort: string) => void) {
  const run = useRef(apply);
  useLayoutEffect(() => { run.current = apply; }, [apply]);
  useEffect(() => {
    const asked = pendingSort.get(route);
    if (!ready || !asked) return;
    pendingSort.delete(route);
    if (Date.now() - asked.at <= ARRIVAL_MS) run.current(asked.sort);
  }, [route, ready]);
}
const chrome = new Map<string, Set<object>>();
const listeners = new Set<() => void>();
function publishToolbarState() {
  for (const listener of listeners) listener();
}
function subscribeToToolbar(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Route pages own filters. The global chrome receives only a label and an
 * action, never a second copy of their filter state. */
/** `connectedOnServer`: the route's header always mounts the toolbar (the
 * Header registers it for every pathname), so the server HTML can already
 * have the connected layout. Without it the first frame shows the fallback
 * row and hydration removes it, which shifts the page (MEH-3080, CLS 0.12
 * on /producers desktop). */
export function useMobileDiscoveryToolbar({ route, scopeLabel, locationLabel, onLocation, filterLabel, open, onOpen, count, panelId, searchQuery, mapHref, onSearch, searchLabel, scopedSearch, askBusiness, onFilterIntent, keepFilterSlot, enabled = true, connectedOnServer = false }: Toolbar & { connectedOnServer?: boolean }) {
  const owner = useRef({});
  const action = useRef(onOpen);
  const place = useRef(onLocation);
  const hasLocation = Boolean(onLocation);
  const search = useRef(onSearch);
  const scope = useRef(scopedSearch);
  const ask = useRef(askBusiness);
  const hasAsk = Boolean(askBusiness);
  const hasScope = Boolean(scopedSearch);
  const hasFilter = Boolean(onOpen);
  const hasSearch = Boolean(onSearch);
  useLayoutEffect(() => { action.current = onOpen; search.current = onSearch; scope.current = scopedSearch; ask.current = askBusiness; place.current = onLocation; }, [onOpen, onSearch, scopedSearch, askBusiness, onLocation]);
  useLayoutEffect(() => {
    if (!enabled) return;
    const key = owner.current;
    entries.set(route, {
      owner: key,
      data: {
        route, scopeLabel, locationLabel, filterLabel, open, count, panelId, searchQuery, mapHref, searchLabel, onFilterIntent, keepFilterSlot,
        onLocation: hasLocation ? () => place.current?.() : undefined,
        askBusiness: hasAsk ? (from) => ask.current?.(from) : undefined,
        scopedSearch: hasScope ? (actions) => scope.current?.(actions) : undefined,
        onOpen: hasFilter ? () => action.current?.() : undefined,
        onSearch: hasSearch ? (query) => search.current?.(query) : undefined,
      },
    });
    publishToolbarState();
    const asked = pendingLocation.get(route);
    if (asked !== undefined && hasLocation) {
      pendingLocation.delete(route);
      if (Date.now() - asked <= PENDING_MS) place.current?.();
    }
    return () => {
      if (entries.get(route)?.owner === key) {
        entries.delete(route);
        publishToolbarState();
      }
    };
  }, [route, scopeLabel, locationLabel, filterLabel, open, count, panelId, searchQuery, mapHref, searchLabel, onFilterIntent, keepFilterSlot, hasFilter, hasSearch, hasScope, hasAsk, hasLocation, enabled]);
  return useSyncExternalStore(subscribeToToolbar, () => enabled && Boolean(chrome.get(route)?.size), () => enabled && connectedOnServer);
}

/** Read the route's controls without claiming to be global chrome. */
export function useDiscoveryToolbarState(route: string) {
  return useSyncExternalStore(subscribeToToolbar, () => entries.get(route)?.data ?? null, () => null);
}

export function useHeaderDiscoveryToolbar(route: string) {
  const owner = useRef({});
  useLayoutEffect(() => {
    const key = owner.current;
    const mounts = chrome.get(route) ?? new Set<object>();
    mounts.add(key);
    chrome.set(route, mounts);
    publishToolbarState();
    return () => {
      mounts.delete(key);
      if (mounts.size === 0) chrome.delete(route);
      publishToolbarState();
    };
  }, [route]);
  return useDiscoveryToolbarState(route);
}

/** Open a registered filter panel for the current route only; the header's
 * «סינון» opens it at every width. */
// `filters: false` registers the city control without a «סינון» button: a page
// whose sheet would be empty (MEH-3080, /experiences once its city field left).
export function useMobileDiscoveryPanel({ filters = true, ...options }: Omit<Toolbar, "open" | "onOpen"> & { filters?: boolean }) {
  const { route, enabled = true } = options;
  const [openRoute, setOpenRoute] = useState<string | null>(null);
  const open = enabled && openRoute === route;
  const onOpen = useCallback(() => setOpenRoute(route), [route]);
  const onClose = useCallback(() => setOpenRoute(null), []);
  const connected = useMobileDiscoveryToolbar({ ...options, open, onOpen: filters ? onOpen : undefined });
  // Forget an open panel on navigation.
  if (openRoute !== null && !open) setOpenRoute(null);
  return { connected, open, onClose };
}
