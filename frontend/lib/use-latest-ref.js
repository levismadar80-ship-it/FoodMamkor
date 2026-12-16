// @ts-check
"use client";

/**
 * Module:   use-latest-ref
 * Purpose:  A ref that always holds the latest value of a prop or callback,
 *           for code that runs later and outside render: a listener bound
 *           once, a third-party callback (Google / Apple sign-in), an event
 *           handler that must not be re-created. Replaces
 *           `const r = useRef(v); r.current = v;`, which writes a ref during
 *           render (eslint react-hooks/refs, MEH-4467): a render React throws
 *           away would still have moved the ref.
 *           Synced in a layout effect, so it is current before any effect
 *           and any user event of that commit.
 * Does NOT: replace `useEffectEvent` — inside an effect, prefer that (the
 *           function is read where it runs). This is for callers outside
 *           effects, which `useEffectEvent` may not be called from.
 * Related:  React docs «Separating Events from Effects»; eslint
 *           react-hooks/refs, ratcheted in scripts/checks/eslint-ratchet-baseline.tsv.
 */

import { useLayoutEffect, useRef } from "react";

/**
 * @template T
 * @param {T} value
 * @returns {import("react").RefObject<T>}
 */
export function useLatestRef(value) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
