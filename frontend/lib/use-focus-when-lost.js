// @ts-check
/**
 * Module:   use-focus-when-lost
 * Purpose:  A button that removes itself (it opens a confirm in its place, or
 *           deletes its row) drops focus on <body>, and a keyboard user starts
 *           again from the top of the page. Name where focus goes next, and it
 *           lands there once the page has drawn the change (WCAG 2.4.3).
 * Does NOT: move focus that is somewhere real: a visitor who went on to another
 *           field while the request ran stays there. A dialog's return to its
 *           trigger is lib/use-focus-return.js.
 * History:  MEH-3506 (creation).
 */
import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * @param {import("react").RefObject<HTMLElement | null>} box holds the targets
 * @returns {(...names: string[]) => void} `data-focus` values, first usable wins
 */
export function useFocusWhenLost(box) {
  const wanted = useRef(/** @type {string[]} */ ([]));
  // No dependency list: the change can arrive a render later (after a request).
  // A layout effect: focus moves with the change itself, never a frame after it.
  useLayoutEffect(() => {
    if (wanted.current.length === 0) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    for (const name of wanted.current) {
      const target = box.current?.querySelector(`[data-focus="${name}"]:not(:disabled)`);
      if (target instanceof HTMLElement) {
        wanted.current = [];
        target.focus();
        return;
      }
    }
  });
  return useCallback((/** @type {string[]} */ ...names) => {
    wanted.current = names;
  }, []);
}
