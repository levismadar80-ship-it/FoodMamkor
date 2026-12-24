// @ts-check
/**
 * Module:   use-kept-draft
 * Purpose:  `useState` for what a person typed in a window or a form that can
 *           close before it is sent. Closing it (X, Escape, Back, a tap
 *           outside, another page of the site) keeps the text for the next
 *           time it opens. Apple HIG «Modality»: no data loss on dismissal.
 * Touches:  this tab's memory only, never storage: it can hold a name, a
 *           phone and an address. Emptied on sign-out.
 * Does NOT: survive a page refresh, or keep a text whose `start` changed
 *           meanwhile (the saved item was updated, another template was
 *           picked): the person then sees the new one. Never keep a code.
 * Related:  components/public/OrderSheet.jsx (its own drafts, MEH-3640),
 *           docs/DESIGN.md «Typed text is never lost».
 */
import { useCallback, useRef, useState } from "react";

import { onSignOut } from "@/lib/sign-out-cleanup";

/** @type {Map<string, { from: string, value: any }>} */
const drafts = new Map();
// `from` of a draft whose form decides by itself what of it to use.
const BY_FORM = "";

/** On sign-out, and in tests. */
export function forgetKeptDrafts() {
  drafts.clear();
}
onSignOut(forgetKeptDrafts);

/** Two starts that read the same. A list row's React `key` differs each time. @param {any} start */
const fingerprint = (start) => JSON.stringify(start, (name, v) => (name === "key" ? undefined : v));

/** Keep a text that came from elsewhere (a guest back from signing in). @param {string} key @param {any} value */
export function keepDraft(key, value) {
  drafts.set(key, { from: BY_FORM, value });
}

/**
 * @template T
 * @param {string} key  which window, and for which item: «review-report:<id>»
 * @param {T | ((kept: any) => T)} start  what it opens with. A value: the kept
 *   text is used only if it was typed over this same value. A function: it
 *   gets the kept text (or undefined) and builds the form itself.
 * @returns {readonly [T, (change: T | ((old: T) => T)) => void, () => void]}
 *   the value, its setter, and `forget`: call it once sent, or on «ביטול».
 */
export function useKeptDraft(key, start) {
  const [from] = useState(() => (typeof start === "function" ? BY_FORM : fingerprint(start)));
  const [value, setValue] = useState(() => {
    const kept = drafts.get(key);
    if (typeof start === "function") return /** @type {(kept: any) => T} */ (start)(kept?.value);
    return /** @type {T} */ (kept?.from === from ? kept.value : start);
  });
  // The newest value, so two changes in one event both count.
  const latest = useRef(value);
  const set = useCallback((/** @type {any} */ change) => {
    latest.current = typeof change === "function" ? change(latest.current) : change;
    drafts.set(key, { from, value: latest.current });
    setValue(latest.current);
  }, [key, from]);
  const forget = useCallback(() => { drafts.delete(key); }, [key]);
  return [value, set, forget];
}
