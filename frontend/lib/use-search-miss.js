// @ts-check
"use client";
/**
 * Module:   use-search-miss
 * Purpose:  Counts a search that found nothing and was left there. The box asks
 *           the server on every keystroke, so it writes nothing itself; this
 *           sends the words once, when the box closes over «no results»
 *           (Algolia too counts the end of the typing, not each letter).
 *           Sapir reads them in the admin's «searches that found nothing».
 * Does NOT: send words that went on to /producers?q= (that list counts them),
 *           send the same words twice in a page load, or wait for an answer.
 * Related:  components/HeroSearch.jsx · backend routers/search.py
 *           POST /search/miss (drops words that may hold a phone or an email).
 * History:  MEH-4467 (creation).
 */
import { useCallback, useEffect, useRef } from "react";

/** @type {Set<string>} */
const sent = new Set();

// The most POST /search/miss takes. Longer words are not sent at all: cut here,
// the server could not see a phone number in the part that was dropped.
const LONGEST = 200;

/** @param {string} words */
function send(words) {
  if (words.length > LONGEST) return;
  const key = words.toLowerCase();
  if (sent.has(key)) return;
  sent.add(key);
  try {
    fetch("/api/search/miss", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: words }),
      keepalive: true,
    }).catch(() => { /* a lost search-miss count is not worth a message or a retry; keepalive already tries past unload */ });
  } catch {
    // counting is best-effort
  }
}

/**
 * @param {boolean} open
 * @param {string | null} words what found nothing, or null
 * @returns {(q: string) => void} call it when a search for `q` goes on to the list
 */
export function useSearchMiss(open, words) {
  const left = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    if (open) left.current = words;
  }, [open, words]);
  useEffect(() => {
    if (!open) return undefined;
    return () => {
      if (left.current) send(left.current);
      left.current = null;
    };
  }, [open]);
  return useCallback((q) => {
    if (left.current === q) left.current = null;
  }, []);
}

/** Test seam: forget what was sent. */
export function resetSearchMisses() {
  sent.clear();
}
