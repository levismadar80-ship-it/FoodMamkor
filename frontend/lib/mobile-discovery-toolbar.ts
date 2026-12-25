"use client";

/**
 * Purpose: How a page hands its search, filter and location actions to the shared mobile header.
 */
import type { ReactNode } from "react";
import { useMediaQuery } from "@/lib/use-client-store";
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

type ScopedSearch = (actions: { close: () => void; searchSite: (query: string) => void }) => ReactNode;

type Toolbar = {
  route: string;
  scopeLabel?: string;
  locationLabel?: string;
  onLocation?: () => void;
  /** The city of an earlier visit, offered in the header's city button. */
  savedCity?: { city: string | null; ready: boolean; onPick: (city: string) => void };
  filterLabel?: string;
  open?: boolean;
  onOpen?: () => void;
  searchQuery?: string;
  mapHref?: string;
  searchLabel?: string;
  scopedSearch?: ScopedSearch;
  askBusiness?: (from: "header" | "search") => void;
  onSearch?: (query: string) => void;
  count?: number;
  panelId?: string;
  enabled?: boolean;
};

const entries = new Map<string, { owner: object; data: Toolbar }>();
/** A tap on the header's area button that came before the route's page
 * registered its action (the header hydrates first). The page runs it once
 * it registers, so the tap is not lost. Kept briefly: a request older than
 * PENDING_MS is dropped, not replayed on a later visit (MEH-3080). */
const PENDING_MS = 5_000;
const pendingLocation = new Map<string, number>();

/** The header's area button: run the route's action, or keep the request
 * until the page registers one. */
export function requestDiscoveryLocation(route: string) {
  const action = entries.get(route)?.data.onLocation;
  if (action) action();
  else pendingLocation.set(route, Date.now());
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
export function useMobileDiscoveryToolbar({ route, scopeLabel, locationLabel, onLocation, savedCity, filterLabel, open, onOpen, count, panelId, searchQuery, mapHref, onSearch, searchLabel, scopedSearch, askBusiness, enabled = true, connectedOnServer = false }: Toolbar & { connectedOnServer?: boolean }) {
  const owner = useRef({});
  const action = useRef(onOpen);
  const place = useRef(onLocation);
  const pickSaved = useRef(savedCity?.onPick);
  const offers = Boolean(savedCity);
  const offeredCity = savedCity?.city ?? null;
  const offerReady = Boolean(savedCity?.ready);
  const hasLocation = Boolean(onLocation);
  const search = useRef(onSearch);
  const scope = useRef(scopedSearch);
  const ask = useRef(askBusiness);
  const hasAsk = Boolean(askBusiness);
  const hasScope = Boolean(scopedSearch);
  const hasFilter = Boolean(onOpen);
  const hasSearch = Boolean(onSearch);
  useLayoutEffect(() => { action.current = onOpen; search.current = onSearch; scope.current = scopedSearch; ask.current = askBusiness; place.current = onLocation; pickSaved.current = savedCity?.onPick; }, [onOpen, onSearch, scopedSearch, askBusiness, onLocation, savedCity?.onPick]);
  useLayoutEffect(() => {
    if (!enabled) return;
    const key = owner.current;
    entries.set(route, {
      owner: key,
      data: {
        route, scopeLabel, locationLabel, filterLabel, open, count, panelId, searchQuery, mapHref, searchLabel,
        onLocation: hasLocation ? () => place.current?.() : undefined,
        savedCity: offers ? { city: offeredCity, ready: offerReady, onPick: (city) => pickSaved.current?.(city) } : undefined,
        askBusiness: hasAsk ? (from) => ask.current?.(from) : undefined,
        scopedSearch: hasScope ? (actions) => scope.current?.(actions) : undefined,
        onOpen: hasFilter ? () => action.current?.() : undefined,
        onSearch: hasSearch ? (query) => search.current?.(query) : undefined,
      },
    });
    publishToolbarState();
    const asked = pendingLocation.get(route);
    // MEH-3080: the button may have shown «חיפה?» when it was tapped, so the tap
    // does what it said. Wait until the page knows whether it offers a city.
    if (asked !== undefined && hasLocation && (!offers || offerReady)) {
      pendingLocation.delete(route);
      const fresh = Date.now() - asked <= PENDING_MS;
      if (fresh && offeredCity && !locationLabel) pickSaved.current?.(offeredCity);
      else if (fresh) place.current?.();
    }
    return () => {
      if (entries.get(route)?.owner === key) {
        entries.delete(route);
        publishToolbarState();
      }
    };
  }, [route, scopeLabel, locationLabel, filterLabel, open, count, panelId, searchQuery, mapHref, searchLabel, hasFilter, hasSearch, hasScope, hasAsk, hasLocation, offers, offeredCity, offerReady, enabled]);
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

/** Open a registered filter panel for the current route only. A desktop
 * resize dismisses the mobile sheet so its focus trap cannot outlive it. */
// `filters: false` registers the city control without a «סינון» button: a page
// whose sheet would be empty (MEH-3080, /experiences once its city field left).
export function useMobileDiscoveryPanel({ filters = true, ...options }: Omit<Toolbar, "open" | "onOpen"> & { filters?: boolean }) {
  const { route, enabled = true } = options;
  const [openRoute, setOpenRoute] = useState<string | null>(null);
  const open = enabled && openRoute === route;
  const onOpen = useCallback(() => setOpenRoute(route), [route]);
  const onClose = useCallback(() => setOpenRoute(null), []);
  const connected = useMobileDiscoveryToolbar({ ...options, open, onOpen: filters ? onOpen : undefined });
  const desktop = useMediaQuery("(min-width: 768px)");
  // Forget a mobile sheet on navigation or resize. A standalone panel
  // without connected header controls is also used on desktop.
  if (openRoute !== null && (!open || (connected && desktop))) setOpenRoute(null);
  return { connected, open, onClose };
}
