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

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { showToast } from "@/lib/toast";
import { STORAGE_KEY, cleanProfile, matchParams, saveProfile } from "@/lib/personal-match";

/** /producers' own page size; a match set past it is cut (re-order only). */
const MATCH_LIMIT = 100;
const CHANGED = "personal-match-changed";
const NONE = /** @type {any[]} */ ([]);

/** @typedef {import("@/lib/personal-match").Profile} Profile */

/** @param {() => void} onChange */
function subscribeToAnswers(onChange) {
  globalThis.addEventListener(CHANGED, onChange);
  globalThis.addEventListener("storage", onChange);
  return () => {
    globalThis.removeEventListener(CHANGED, onChange);
    globalThis.removeEventListener("storage", onChange);
  };
}

/** The stored string: a stable snapshot, so React re-renders only on a change. */
function readStoredAnswers() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- read after hydration (server snapshot is null): it only re-orders a list the server already sent, and the chip it marks is always there (MEH-4360)
    return globalThis.localStorage.getItem(STORAGE_KEY);
  } catch {
    // cannot read: no answers, the list keeps its order
    return null;
  }
}

/** @param {string | null} raw @returns {Profile | null} */
function parse(raw) {
  try {
    return raw ? cleanProfile(JSON.parse(raw)) : null;
  } catch {
    // garbled answers: no profile, the list keeps its order
    return null;
  }
}

/** @param {Profile | null} next */
function store(next) {
  saveProfile(next);
  globalThis.dispatchEvent(new Event(CHANGED));
}

/**
 * @param {{ noMatchText?: string, failedText?: string, enabled?: boolean }} [options] noMatchText: said
 *   once in a toast when answers just applied match no business (a toast, so
 *   the list does not move; a reload with the same answers says nothing).
 *   failedText: said the same way when the businesses could not be read; the same
 *   answers applied again ask again.
 *   enabled: false while the catalogue is below the quiz gate (personalMatchOn).
 */
export default function usePersonalMatch({ noMatchText, failedText, enabled = true } = {}) {
  const raw = useSyncExternalStore(subscribeToAnswers, readStoredAnswers, () => null);
  // Off (too few businesses): stored answers are kept but neither read nor applied.
  const profile = useMemo(() => (enabled ? parse(raw) : null), [raw, enabled]);
  const [open, setOpen] = useState(false);
  // The answer belongs to the query it was asked for, so a stale answer is
  // never shown for new answers and nothing has to be reset in an effect.
  const [answer, setAnswer] = useState(/** @type {{ raw: string | null, items: any[], asked: number }} */ ({ raw: null, items: [], asked: 0 }));
  const [asked, setAsked] = useState(0);
  const justApplied = useRef(false);

  useEffect(() => {
    if (!profile) return undefined;
    let live = true;
    api
      .get("/producers", { params: { ...matchParams(profile), limit: MATCH_LIMIT, offset: 0 } })
      .then((res) => {
        if (!live) return;
        const items = Array.isArray(res.data) ? res.data : [];
        setAnswer({ raw, items, asked });
        if (justApplied.current && items.length === 0 && noMatchText) showToast.info(noMatchText);
        justApplied.current = false;
      })
      // A failed read leaves the list in its own order; nothing is claimed.
      .catch(() => {
        if (!live) return;
        setAnswer({ raw, items: [], asked });
        if (justApplied.current && failedText) showToast.error(failedText);
        justApplied.current = false;
      });
    return () => { live = false; };
  }, [profile, raw, asked, noMatchText, failedText]);

  const matched = profile && answer.raw === raw ? answer.items : NONE;
  const matchIds = useMemo(() => new Set(matched.map((item) => item.id)), [matched]);

  const apply = useCallback((/** @type {Profile} */ next) => {
    justApplied.current = true;
    setAsked((times) => times + 1);
    store(next);
    setOpen(false);
    // The answers stay on this device: the event says only that they were set.
    trackEvent("personal_match_apply");
  }, []);

  const clear = useCallback(() => {
    store(null);
    setOpen(false);
    trackEvent("personal_match_clear");
  }, []);

  // False only while the answers' businesses are on their way.
  const settled = !profile || (answer.raw === raw && answer.asked === asked);

  return { profile, open, setOpen, apply, clear, matchIds, matched, settled, asked };
}
