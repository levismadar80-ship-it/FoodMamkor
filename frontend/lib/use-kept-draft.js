// @ts-check
/**
 * Module:   use-kept-draft
 * Purpose:  `useState` for what a person typed in a window or a form that can
 *           close before it is sent. Closing it (X, Escape, Back, a tap
 *           outside, another page of the site) keeps the text for the next
 *           time it opens. Apple HIG «Modality»: no data loss on dismissal.
 * Touches:  this tab's memory only, never storage: it can hold a name, a
 *           phone and an address. Emptied on sign-out; a text typed while
 *           signed in opens only for that person (her session can expire and
 *           someone else sign in, with no sign-out between).
 * Does NOT: survive a page refresh, or keep a text whose `start` changed
 *           meanwhile (the saved item was updated, another template was
 *           picked): the person then sees the new one. Never keep a code.
 * Related:  components/public/OrderSheet.jsx (its own drafts, MEH-3640),
 *           docs/DESIGN.md «Typed text is never lost».
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { useOptionalAuth } from "@/lib/auth-context";
import { onSignOut } from "@/lib/sign-out-cleanup";

/** @type {Map<string, { from: string, by: string | null, value: any }>} `by`: who typed it, null for a guest */
const drafts = new Map();
// `from` of a draft whose form decides by itself what of it to use.
const BY_FORM = "";
/** Which open form keeps under a key: the last one opened.
 * @type {Map<string, object>} */
const holders = new Map();
// Counts sign-outs: a form still open from before one no longer keeps.
let round = 0;

/** On sign-out, and in tests. */
export function forgetKeptDrafts() {
  drafts.clear();
  round += 1;
}
onSignOut(forgetKeptDrafts);

/** Two starts that read the same. A list row's React `key` differs each time. @param {any} start */
const fingerprint = (start) => JSON.stringify(start, (name, v) => (name === "key" ? undefined : v));

/** The key of an owner's form: hers or a business the admin fills, a saved item or a new one.
 * @param {string} kind @param {string | null} businessId @param {string} mode @param {any} initial */
export const formKey = (kind, businessId, mode, initial) =>
  `${kind}:${businessId ?? "me"}:${mode === "edit" ? initial?.id : "new"}`;

/** Keep a text that came from elsewhere (a guest back from signing in). @param {string} key @param {any} value */
export function keepDraft(key, value) {
  drafts.set(key, { from: BY_FORM, by: null, value });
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
  const me = /** @type {any} */ (useOptionalAuth())?.user?.id ?? null;
  // Once known, she stays the owner when her session expires mid-typing.
  const [by, setBy] = useState(me);
  if (me !== null && me !== by) setBy(me);
  const [opened] = useState(() => round);
  const [from] = useState(() => (typeof start === "function" ? BY_FORM : fingerprint(start)));
  const [blank] = useState(() => (typeof start === "function" ? /** @type {(kept: any) => T} */ (start)(undefined) : start));
  const [value, setValue] = useState(() => {
    const found = drafts.get(key);
    const kept = found && (found.by === null || found.by === me) ? found : undefined;
    if (typeof start === "function") return kept ? /** @type {(kept: any) => T} */ (start)(kept.value) : blank;
    return /** @type {T} */ (kept?.from === from ? kept.value : blank);
  });
  // The newest value, so two changes in one event both count.
  const latest = useRef(value);
  const dropped = useRef(false);
  // A photo or an AI answer can arrive after the text was sent or dropped, or
  // after the form was opened again: only the key's holder still keeps.
  const [self] = useState(() => ({}));
  const set = useCallback((/** @type {any} */ change) => {
    latest.current = typeof change === "function" ? change(latest.current) : change;
    if (holders.get(key) === self && opened === round) drafts.set(key, { from, by, value: latest.current });
    setValue(latest.current);
  }, [key, from, by, opened, self]);
  const forget = useCallback(() => {
    dropped.current = true;
    holders.delete(key);
    drafts.delete(key);
  }, [key]);
  useEffect(() => {
    holders.set(key, self);
    // A guest who signed in: from now on the text is hers alone.
    const mine = drafts.get(key);
    if (mine && mine.by === null) drafts.set(key, { ...mine, by });
  }, [key, self, by]);
  // Next keeps a page she left alive (cacheComponents): coming back to it must
  // not show the text she sent or dropped.
  useEffect(() => {
    dropped.current = false;
    return () => {
      if (!dropped.current) return;
      latest.current = blank;
      setValue(blank);
    };
  }, [blank]);
  return [value, set, forget];
}
