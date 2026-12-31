// @ts-check
"use client";

/**
 * Module:   lib/use-keyed-read
 * Purpose:  One async read per `key`, with no state reset inside an effect
 *           (react-hooks/set-state-in-effect, MEH-4467). The answer is stored
 *           with the key it answered, and «loading» / «failed» are derived by
 *           comparing keys, so a new key (a retry counter, another id) starts
 *           clean on its very first render instead of one render later.
 * For:      screens that read with the plain `api` client and need a retry or
 *           a re-read after a write, where the shared SWR cache of
 *           `useUserApi` (lib/use-api.js) does not fit. Prefer `useUserApi`
 *           for a read other screens share.
 * Also:     useOnRead tells a parent that a read has answered.
 * Returns:  { data, error, loading, setData }
 *           data    — the last successful answer; kept while a new key loads
 *                     and after a failure (the caller decides what to show).
 *                     null before any answer.
 *           error   — the failure of the CURRENT key, else null
 *           loading — no answer (success or failure) for the current key yet
 *           setData — replace `data` without a read (after a save); takes a
 *                     value or an updater, like a state setter
 *           key null = no read (auth still loading, not allowed): loading.
 * Keys:     use a key that only moves forward (a counter, an id): returning
 *           to a key that already answered shows that old answer at once.
 */

import { useCallback, useEffect, useEffectEvent, useState } from "react";

/**
 * @template T
 * @param {string | null} key
 * @param {() => Promise<T>} read
 */
export function useKeyedRead(key, read) {
  const [result, setResult] = useState(
    /** @type {{ key: string | null, data: T | null, error: unknown }} */ ({ key: null, data: null, error: null }),
  );
  // The latest `read` without making it a dependency: the read runs when the
  // key changes, not when the caller passes a new closure.
  const runRead = useEffectEvent(() => read());

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    runRead().then(
      (data) => {
        if (!cancelled) setResult({ key, data, error: null });
      },
      (error) => {
        if (!cancelled) setResult((prev) => ({ key, data: prev.data, error: error ?? new Error("read failed") }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);

  const setData = useCallback(
    /** @param {T | null | ((prev: T | null) => T | null)} next */
    (next) =>
      setResult((prev) => ({
        ...prev,
        data: typeof next === "function" ? /** @type {Function} */ (next)(prev.data) : next,
      })),
    [],
  );

  const answered = key !== null && result.key === key;
  return { data: result.data, error: answered ? result.error : null, loading: !answered, setData };
}

/**
 * Tell the parent once a read has answered (or failed), so that it can show
 * several reads together instead of letting each one push the next down.
 * @param {boolean} loading
 * @param {(() => void) | undefined} onRead
 */
export function useOnRead(loading, onRead) {
  const tell = useEffectEvent(() => onRead?.());
  useEffect(() => {
    if (!loading) tell();
  }, [loading]);
}
