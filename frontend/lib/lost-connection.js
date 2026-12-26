// @ts-check
/**
 * Module:   lost-connection
 * Purpose:  What the error screen does by itself when the page is missing
 *           because the network dropped: one more try after a second, and
 *           another when the browser says the network is back (MEH-4467).
 *           More than one timed try hardly helps: Chromium measured about 40%
 *           success on the first retry and about 5% by the third
 *           (groups.google.com/a/chromium.org/g/net-dev/c/trjBD-PvjHA).
 * Does NOT: touch a fault of our own (a bug, a 500): those are not retried
 *           unasked, so a broken page can't send itself in a loop.
 * Used by:  app/[locale]/error.js; app/global-error.js takes only the second try
 *           (a page cut a second time can take the whole layout with it).
 */
import { useEffect, useState } from "react";

const TRY_AFTER_MS = 1000;
/** A page that fails again within this time waits for the visitor. */
const ONE_TRY_PER_MS = 60_000;

/** Safari, Chrome (two wordings), Firefox, and React when the answer ends early. */
const LOST = /^(load failed|failed to fetch|network error|networkerror|the network connection was lost|connection closed)/i;

/** @param {any} error a server fault carries a `digest` */
function isLostConnection(error) {
  return !error?.digest && LOST.test(error?.message ?? "");
}

/** Code of the page that did not download: only a full load asks for it again. @param {any} error */
export function isLostCode(error) {
  return error?.name === "ChunkLoadError";
}

// Outside React: the screen is drawn anew after every failed try.
/** @type {Set<string>} */
const tried = new Set();

function mayTry() {
  return navigator.onLine !== false && !tried.has(window.location.pathname);
}

/**
 * Asks once more when the browser says the network is back.
 * @param {unknown} error
 * @param {() => void} again
 */
export function useAgainWhenOnline(error, again) {
  useEffect(() => {
    if (!isLostConnection(error) && !isLostCode(error)) return;
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  });
}

/**
 * @param {unknown} error
 * @param {() => void} again asks for the page once more
 * @returns {boolean} true while a try of its own is about to start
 */
export function useComeBack(error, again) {
  const lost = isLostConnection(error);
  const [soon, setSoon] = useState(() => lost && mayTry());

  useEffect(() => {
    if (!soon) return;
    const timer = setTimeout(() => {
      const { pathname } = window.location;
      tried.add(pathname);
      setTimeout(() => tried.delete(pathname), ONE_TRY_PER_MS);
      setSoon(false);
      again();
    }, TRY_AFTER_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `again` is new at every draw; the wait must not start over
  }, [soon]);

  useAgainWhenOnline(error, again);

  return soon;
}
