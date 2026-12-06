// @ts-check
"use client";
/**
 * Module:   use-personal-match
 * Purpose:  /producers' «התאמה אישית» state: the saved answers, the sheet's
 *           open state, and the ids of the businesses that match (one GET
 *           /producers with the existing filters + allergen_free).
 * Touches:  localStorage `personal_match_v1` (through lib/personal-match.js).
 * Does NOT: render (PersonalMatchSheet.jsx, PersonalMatchChip in
 *           ProducersClient.jsx); hide a business.
 * Related:  lib/personal-match.js, components/ProducersClient.jsx.
 * History:  MEH-4360 (creation).
 */

import { useCallback, useEffect, useState } from "react";

import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { loadProfile, matchParams, saveProfile } from "@/lib/personal-match";

/** /producers' own page size; a match set past it is cut (re-order only). */
const MATCH_LIMIT = 100;

/** @typedef {import("@/lib/personal-match").Profile} Profile */

export default function usePersonalMatch() {
  const [profile, setProfile] = useState(/** @type {Profile | null} */ (null));
  const [open, setOpen] = useState(false);
  const [matchIds, setMatchIds] = useState(() => new Set());
  const [matched, setMatched] = useState(/** @type {any[]} */ ([]));

  // Read after mount: the server page cannot know this device's answers.
  useEffect(() => { setProfile(loadProfile()); }, []);

  useEffect(() => {
    if (!profile) {
      setMatchIds(new Set());
      setMatched([]);
      return undefined;
    }
    let live = true;
    api
      .get("/producers", { params: { ...matchParams(profile), limit: MATCH_LIMIT, offset: 0 } })
      .then((r) => {
        if (!live) return;
        const items = Array.isArray(r.data) ? r.data : [];
        setMatched(items);
        setMatchIds(new Set(items.map((p) => p.id)));
      })
      // A failed read leaves the list in its own order; nothing is claimed.
      .catch(() => { if (live) { setMatched([]); setMatchIds(new Set()); } });
    return () => { live = false; };
  }, [profile]);

  const apply = useCallback((/** @type {Profile} */ next) => {
    saveProfile(next);
    setProfile(loadProfile());
    setOpen(false);
    trackEvent("personal_match_apply", {
      diet: next.diet || "none",
      allergens: next.allergens.length,
      city: Boolean(next.city),
      receive: next.receive,
    });
  }, []);

  const clear = useCallback(() => {
    saveProfile(null);
    setProfile(null);
    setOpen(false);
    trackEvent("personal_match_clear");
  }, []);

  return { profile, open, setOpen, apply, clear, matchIds, matched };
}
