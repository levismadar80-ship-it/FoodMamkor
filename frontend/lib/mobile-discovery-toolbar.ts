"use client";

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

type Toolbar = {
  route: string;
  scopeLabel?: string;
  filterLabel: string;
  open: boolean;
  onOpen: () => void;
  count?: number;
};

const entries = new Map<string, { owner: object; data: Toolbar }>();
const chrome = new Map<string, Set<object>>();
const listeners = new Set<() => void>();
function publish() {
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Route pages own filters. The global chrome receives only a label and an
 * action, never a second copy of their filter state. */
export function useMobileDiscoveryToolbar({ route, scopeLabel, filterLabel, open, onOpen, count }: Toolbar) {
  const owner = useRef({});
  const action = useRef(onOpen);
  useLayoutEffect(() => { action.current = onOpen; }, [onOpen]);
  useLayoutEffect(() => {
    const key = owner.current;
    entries.set(route, { owner: key, data: { route, scopeLabel, filterLabel, open, onOpen: () => action.current(), count } });
    publish();
    return () => {
      if (entries.get(route)?.owner === key) {
        entries.delete(route);
        publish();
      }
    };
  }, [route, scopeLabel, filterLabel, open, count]);
  return useSyncExternalStore(subscribe, () => Boolean(chrome.get(route)?.size), () => false);
}

export function useHeaderDiscoveryToolbar(route: string) {
  const owner = useRef({});
  useLayoutEffect(() => {
    const key = owner.current;
    const mounts = chrome.get(route) ?? new Set<object>();
    mounts.add(key);
    chrome.set(route, mounts);
    publish();
    return () => {
      mounts.delete(key);
      if (mounts.size === 0) chrome.delete(route);
      publish();
    };
  }, [route]);
  return useSyncExternalStore(subscribe, () => entries.get(route)?.data ?? null, () => null);
}
