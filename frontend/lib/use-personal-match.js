// @ts-check
"use client";
/**
 * Module:   use-personal-match
 * Purpose:  /producers' «התאמה אישית» state: the saved answers, the sheet's
 *           open state, and the ids of the businesses that match (one GET
 *           /producers with the existing filters + allergen_free).
 * Touches:  localStorage `personal_match_v1` (through lib/personal-match.js).
 * Does NOT: render (PersonalMatchSheet.jsx, the chip in ProducersClient.jsx);
 *           hide a business.
 * Related:  lib/personal-match.js, components/ProducersClient.jsx.
 * History:  MEH-4360 (creation).
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { STORAGE_KEY, cleanProfile, matchParams, saveProfile } from "@/lib/personal-match";

/** /producers' own page size; a match set past it is cut (re-order only). */
const MATCH_LIMIT = 100;
const CHANGED = "personal-match-changed";
const NONE = /** @type {any[]} */ ([]);

/** @typedef {import("@/lib/personal-match").Profile} Profile */

/** @param {() => void} onChange */
function subscribe(onChange) {
  globalThis.addEventListener(CHANGED, onChange);
  globalThis.addEventListener("storage", onChange);
  return () => {
    globalThis.removeEventListener(CHANGED, onChange);
    globalThis.removeEventListener("storage", onChange);
  };
}

/** The stored string: a stable snapshot, so React re-renders only on a change. */
function readRaw() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- read after hydration (server snapshot is null): it only re-orders a list the server already sent, and the chip it marks is always there (MEH-4360)
    return globalThis.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** @param {string | null} raw @returns {Profile | null} */
function parse(raw) {
  try {
    return raw ? cleanProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** @param {Profile | null} next */
function store(next) {
  saveProfile(next);
  globalThis.dispatchEvent(new Event(CHANGED));
}

export default function usePersonalMatch() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const profile = useMemo(() => parse(raw), [raw]);
  const [open, setOpen] = useState(false);
  // The answer belongs to the query it was asked for, so a stale answer is
  // never shown for new answers and nothing has to be reset in an effect.
  const [answer, setAnswer] = useState(/** @type {{ raw: string | null, items: any[] }} */ ({ raw: null, items: [] }));

  useEffect(() => {
    if (!profile) return undefined;
    let live = true;
    api
      .get("/producers", { params: { ...matchParams(profile), limit: MATCH_LIMIT, offset: 0 } })
      .then((res) => { if (live) setAnswer({ raw, items: Array.isArray(res.data) ? res.data : [] }); })
      // A failed read leaves the list in its own order; nothing is claimed.
      .catch(() => { if (live) setAnswer({ raw, items: [] }); });
    return () => { live = false; };
  }, [profile, raw]);

  const matched = profile && answer.raw === raw ? answer.items : NONE;
  const matchIds = useMemo(() => new Set(matched.map((item) => item.id)), [matched]);

  const apply = useCallback((/** @type {Profile} */ next) => {
    store(next);
    setOpen(false);
    trackEvent("personal_match_apply", {
      diet: next.diet || "none",
      allergens: next.allergens.length,
      city: Boolean(next.city),
      receive: next.receive,
    });
  }, []);

  const clear = useCallback(() => {
    store(null);
    setOpen(false);
    trackEvent("personal_match_clear");
  }, []);

  return { profile, open, setOpen, apply, clear, matchIds, matched };
}
