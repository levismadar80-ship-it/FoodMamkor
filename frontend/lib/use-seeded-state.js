// @ts-check
"use client";

/**
 * Module:   lib/use-seeded-state
 * Purpose:  Local, editable state seeded from a prop, re-seeded when the
 *           prop's VALUE changes (another card's save patched the profile),
 *           without a `useEffect` that copies the prop into state
 *           (react-hooks/set-state-in-effect, MEH-4467). Re-seeding happens
 *           during render, so the editor never paints one frame of the old
 *           value («You Might Not Need an Effect» → adjusting state when a
 *           prop changes).
 * Usage:    const [days, setDays] = useSeededState(seedKey, () => fromSeed(seed));
 *           `seedKey` is what decides «the stored value changed»: a
 *           serialized payload, or the seed object itself when its identity
 *           only changes with its value. An unrelated re-render with an equal
 *           key keeps in-progress edits. Never pass a key built inline (a new
 *           object or array each render): it would re-seed on every render.
 *           An editor with a Save button uses `useSeededDraft`: the answer
 *           to its own save replaces the form only while the form is still
 *           what was seeded or what was sent, so text typed while the save was
 *           on its way is not wiped (MEH-4467). `useSeededState` always follows the seed
 *           (a search box that follows the address).
 */

import { useState } from "react";

/**
 * @template T
 * @param {unknown} seedKey
 * @param {() => T} makeState
 * @returns {[T, import("react").Dispatch<import("react").SetStateAction<T>>]}
 */
export function useSeededState(seedKey, makeState) {
  const [state, setState] = useState(makeState);
  const [seededFrom, setSeededFrom] = useState(seedKey);
  if (!Object.is(seededFrom, seedKey)) {
    setSeededFrom(seedKey);
    setState(makeState());
  }
  return [state, setState];
}

/**
 * The same for a form that saves: what she typed after pressing Save stays.
 * Save with `send(state, () => api.put(...))`: it marks what goes to the
 * server just before it goes, and clears the mark when the save fails
 * (`markSent` does the same by hand).
 * @template T
 * @param {unknown} seedKey
 * @param {{ make: () => T, toKey: (state: T) => string }} how `toKey` says what a state means (two states with one key are the same form)
 * @returns {[T, import("react").Dispatch<import("react").SetStateAction<T>>, (sent: T | null) => void, <R>(sent: T, request: () => Promise<R>) => Promise<R>]}
 */
export function useSeededDraft(seedKey, { make, toKey }) {
  const [state, setState] = useState(make);
  const [seededFrom, setSeededFrom] = useState(seedKey);
  // What the form showed when it was last seeded, and what was last sent: a
  // form that still holds one of them has nothing of hers to keep.
  const [seededKey, setSeededKey] = useState(() => toKey(state));
  const [sentKey, setSentKey] = useState(/** @type {string | null} */ (null));
  if (!Object.is(seededFrom, seedKey)) {
    const next = make();
    const now = toKey(state);
    setSeededFrom(seedKey);
    setSeededKey(toKey(next));
    setSentKey(null);
    // Kept only while her own save is answered: a value another card moved
    // re-seeds the form as before, so use-seen never vouches for edits made
    // against a value she did not see.
    if (sentKey === null || now === seededKey || now === sentKey) setState(next);
  }
  const markSent = (/** @type {T | null} */ sent) => setSentKey(sent === null ? null : toKey(sent));
  /** @type {<R>(sent: T, request: () => Promise<R>) => Promise<R>} */
  const send = async (sent, request) => {
    markSent(sent);
    try {
      return await request();
    } catch (error) {
      markSent(null);
      throw error;
    }
  };
  return [state, setState, markSent, send];
}
