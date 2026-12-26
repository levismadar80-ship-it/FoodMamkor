// @ts-check
/**
 * Module:   useCopied
 * Purpose:  The one «הועתק» state behind every copy button: what was copied
 *           last, for how long the button says so, and whether the copy
 *           failed. A second tap restarts the time, and an answer that comes
 *           back after `reset()` or after the screen closed is dropped.
 * Does NOT: show anything. The caller draws the label (`ui/CopyLabel.jsx`)
 *           and says a failure its own way (a line under the button, or a
 *           toast when `copy()` answers false). A plain button with nothing
 *           special is `ui/CopyButton.jsx`, which uses this.
 * Related:  lib/clipboard.js (the copy itself) ·
 *           scripts/checks/one-owner-per-job.json «copied-state» (fails a new
 *           hand-made copy of this state) · __tests__/useCopied.test.jsx
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/clipboard";

/** How long a button says «הועתק». */
export const COPIED_MS = 2000;

/**
 * @param {{ ms?: number | null }} [opts] ms: null keeps the state until the
 *   next copy or `reset()`.
 */
export default function useCopied({ ms = COPIED_MS } = {}) {
  const [last, setLastCopied] = useState(/** @type {{ key: string, ok: boolean } | null} */ (null));
  const timer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current += 1;
    clearTimeout(timer.current);
  }, []);
  // Next keeps the page she left alive but hidden, and hiding runs this
  // cleanup: with the timer gone, «הועתק» must go too, or Back shows it stuck.
  useEffect(
    () => () => {
      stop();
      if (ms !== null) setLastCopied(null);
    },
    [ms, stop],
  );

  /**
   * Call it straight from the tap, with no await before it (Safari).
   * @param {string} text
   * @param {string} [key] which button, where one screen has several
   * @returns {Promise<boolean>} true only when the text reached the clipboard
   */
  const copy = useCallback(
    async (text, key = "") => {
      const mine = (run.current += 1);
      const ok = await copyText(text);
      if (mine !== run.current) return ok;
      clearTimeout(timer.current);
      setLastCopied({ key, ok });
      if (ok && ms !== null) timer.current = setTimeout(() => setLastCopied(null), ms);
      return ok;
    },
    [ms],
  );

  const reset = useCallback(() => {
    stop();
    setLastCopied(null);
  }, [stop]);

  return {
    copy,
    reset,
    copied: last?.ok === true,
    copiedKey: last?.ok ? last.key : null,
    failed: last?.ok === false,
    failedKey: last?.ok === false ? last.key : null,
  };
}
