// @ts-check
"use client";

/**
 * Module:   hooks/useWhatsNew
 * Purpose:  Two small client-only state holders for the dashboard home
 *           (MEH-3200): the newest «מה חדש» release the owner has not seen,
 *           and whether the one-time welcome card is still due.
 * Touches:  window.localStorage via lib/whats-new.js; a same-tab window event
 *           so the top card and the bottom row agree after a dismiss.
 * Does NOT: render anything (components/producer/WhatsNew*.jsx,
 *           OwnerWelcomeCard.jsx), or store anything on the server — seen
 *           state is per browser on purpose (no schema change, approved 14/11).
 * History:  MEH-3200 (creation).
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { WHATS_NEW_SEEN_KEY, newToolHrefs, unseenRelease } from "@/lib/whats-new";
import { useMountMoment } from "@/lib/use-client-store";

/** @type {Set<string>} */
const NO_TOOLS = new Set();

const SEEN_EVENT = "mehamakor:whats-new-seen";

/** @returns {string | null} the last version the owner marked as seen. */
function readSeenVersion() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the screen it feeds renders only after the client has auth, so nothing server-painted changes (measured 0 on the dashboard, MEH-3858)
    return window.localStorage.getItem(WHATS_NEW_SEEN_KEY);
  } catch {
    // cannot read the key: treat it as never seen, so the «what's new» note shows once more
    return null;
  }
}

/** @param {string} version */
function markSeen(version) {
  try {
    window.localStorage.setItem(WHATS_NEW_SEEN_KEY, version);
  } catch {
    // Private mode / blocked storage: the card simply shows again next time.
  }
}
export const WELCOME_DISMISSED_KEY = "mehamakor.owner_welcome.dismissed";
const DAY_MS = 24 * 60 * 60 * 1000;
/** A business older than this (day 30 still counts) never sees the welcome card. */
export const WELCOME_WINDOW_DAYS = 30;

/** @param {() => void} onChange */
function subscribeSeen(onChange) {
  window.addEventListener(SEEN_EVENT, onChange);
  return () => window.removeEventListener(SEEN_EVENT, onChange);
}

/** The release objects are module constants, so the snapshot is stable. */
const releaseSnapshot = () => unseenRelease(readSeenVersion());
const serverReleaseSnapshot = () => null;

/**
 * MEH-3817: read through useSyncExternalStore, not a mount effect. The card is
 * mounted after hydration (the dashboard home paints once its reads answer),
 * so it is decided in that same render. Reading localStorage in an effect
 * painted the home without the card and inserted it a frame later, above
 * every other card (CLS 0.10–0.12 on every dashboard test, MEH-3809 guard).
 * While hydrating, React uses the server snapshot (null), so SSR still agrees.
 * @returns {{ release: import("@/lib/whats-new").WhatsNewRelease | null, dismiss: () => void }}
 */
export function useUnseenRelease() {
  const release = useSyncExternalStore(subscribeSeen, releaseSnapshot, serverReleaseSnapshot);

  const dismiss = useCallback(() => {
    if (!release) return;
    markSeen(release.version);
    window.dispatchEvent(new Event(SEEN_EVENT));
  }, [release]);

  return { release, dismiss };
}

/**
 * Tool hrefs that carry a «חדש» pill right now. Empty on the server and before
 * mount (the clock is read in an effect, so SSR and hydration agree).
 * @returns {Set<string>}
 */
export function useNewTools() {
  // The clock is read once, on the mount moment (null on the server and in
  // the hydration render). The same empty Set when nothing is new, so no
  // consumer sees a changed value on mount (it re-ran the layout's /login
  // effect).
  const moment = useMountMoment();
  return useMemo(() => {
    if (!moment) return NO_TOOLS;
    const fresh = newToolHrefs(moment.getTime());
    return fresh.size > 0 ? fresh : NO_TOOLS;
  }, [moment]);
}

/** Mark every release as seen — the archive page calls this on open. */
export function markAllSeen() {
  const r = unseenRelease(readSeenVersion());
  if (!r) return;
  markSeen(r.version);
  window.dispatchEvent(new Event(SEEN_EVENT));
}

/**
 * Is the business new enough for the welcome card?
 * @param {string | null | undefined} createdAt ISO instant of the business.
 * @param {number} now epoch ms.
 */
export function isNewBusiness(createdAt, now) {
  if (!createdAt) return false;
  const t = new Date(createdAt).getTime();
  if (Number.isNaN(t)) return false;
  return now - t <= WELCOME_WINDOW_DAYS * DAY_MS;
}

/**
 * @param {string | null | undefined} createdAt
 * @returns {{ show: boolean, ready: boolean, dismiss: () => void }}
 *   ready — `show` has been worked out for THIS createdAt. Until then the home
 *   keeps its top slot closed, so a card never mounts and is then replaced by
 *   the welcome card (MEH-3200 part 2 review).
 */
export function useOwnerWelcome(createdAt) {
  const [show, setShow] = useState(false);
  const [evaluatedFor, setEvaluatedFor] = useState(
    /** @type {{ v: string | null | undefined } | null} */ (null),
  );
  // Holds the dismissal for this visit even when storage is blocked.
  const closed = useRef(false);

  useEffect(() => {
    let dismissed = closed.current;
    try {
      // eslint-disable-next-line no-restricted-syntax -- the screen it feeds renders only after the client has auth, so nothing server-painted changes (measured 0 on the dashboard, MEH-3858)
      dismissed = dismissed || window.localStorage.getItem(WELCOME_DISMISSED_KEY) === "1";
    } catch {
      // blocked storage: rely on the in-memory flag
    }
    setShow(!dismissed && isNewBusiness(createdAt, Date.now()));
    setEvaluatedFor({ v: createdAt });
  }, [createdAt]);

  const dismiss = useCallback(() => {
    closed.current = true;
    try {
      window.localStorage.setItem(WELCOME_DISMISSED_KEY, "1");
    } catch {
      // blocked storage: hidden for this visit only
    }
    setShow(false);
  }, []);

  return { show, ready: evaluatedFor !== null && evaluatedFor.v === createdAt, dismiss };
}
