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
