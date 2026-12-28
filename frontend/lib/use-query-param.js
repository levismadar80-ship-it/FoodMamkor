// @ts-check
"use client";

/**
 * Module:   use-query-param
 * Purpose:  One query value of the page URL, read without useSearchParams
 *           (which needs a Suspense boundary): null on the server, the value
 *           from the first client render.
 * Does NOT: follow later URL changes; the pages that use it read the value
 *           they were opened with.
 * Related:  lib/use-linked-card.js · lib/use-duplicate-source.js
 * History:  MEH-4462 — the same store lived in both hooks (duplicate-name-guard).
 */

import { useSyncExternalStore } from "react";

const unsubscribe = () => {};
const noSubscribe = () => unsubscribe;

/**
 * @param {string} name
 * @returns {string | null}
 */
export default function useQueryParam(name) {
  return useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(globalThis.location.search).get(name),
    () => null,
  );
}
