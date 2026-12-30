// @ts-check
"use client";

/**
 * Module:   useReloadCards
 * Purpose:  MEH-2572 — the edit page reads the business again after something
 *           outside its cards changed it (the assistant, an accepted text
 *           offer), without losing what the owner is typing.
 * Does NOT: save anything, or decide which card is dirty (page.js).
 * Related:  app/[locale]/producer/dashboard/edit/page.js, ./useTextOffers.js.
 * History:  MEH-2572 (creation, inside page.js); MEH-4467 (a file of its own).
 */

import { useEffect, useRef } from "react";

import api from "@/lib/api";

/** The business as the page shows it: places she moved since it was read.
 * @param {any} profile @param {any[] | null} liveLocations */
export const withLiveLocations = (profile, liveLocations) => profile && { ...profile, locations: liveLocations ?? profile.locations };

/**
 * Reads the business again. Whether a card holds unsaved typing is read when
 * the answer lands, so what she typed meanwhile is not reseeded (MEH-2572).
 * @param {{ anyDirty: boolean, setProfile: Function, rereadLocations: Function, setFillKey: Function }} setters
 * @returns {(onReseed?: () => void) => Promise<void>}
 */
export default function useReloadCards({ anyDirty, setProfile, rereadLocations, setFillKey }) {
  const dirtyNow = useRef(false);
  useEffect(() => { dirtyNow.current = anyDirty; }, [anyDirty]);
  return (onReseed) =>
    api.get("/producers/me").then((r) => {
      setProfile(r.data);
      rereadLocations();
      if (dirtyNow.current) return;
      onReseed?.();
      setFillKey((/** @type {number} */ k) => k + 1);
    }, () => {});
}
