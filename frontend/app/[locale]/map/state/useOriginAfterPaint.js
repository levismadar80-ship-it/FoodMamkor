// @ts-check
/**
 * Module:   useOriginAfterPaint
 * Purpose:  The sort and origin the map's list is ordered by. A new origin
 *           reaches the list one painted frame after it reaches the page.
 * Does NOT: delay a change of the sort alone; that one is the list's own.
 * History:  MEH-4467 (creation).
 */
import { useEffect, useState } from "react";

/**
 * A new origin does two things on a phone: the «מרחק מ…» row pushes the map
 * down 52px, and the list is ordered again, so a card from far below lands on
 * the first line. In one frame the browser counts them as one jump of the whole
 * screen (layout shift 0.905, flows/87); a frame apart it is 0.056. It only
 * showed on days when the daily order put another business first.
 *
 * @template O
 * @param {string} sort
 * @param {O | null} origin
 * @returns {{ sort: string, origin: O | null }}
 */
export function useOriginAfterPaint(sort, origin) {
  const [drawn, setDrawn] = useState({ sort, origin });
  const waiting = drawn.origin !== origin;
  // Kept current, so a later origin holds the order that is on the screen.
  if (!waiting && drawn.sort !== sort) setDrawn({ sort, origin });
  useEffect(() => {
    if (!waiting) return undefined;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setDrawn({ sort, origin }));
    });
    return () => cancelAnimationFrame(id);
  }, [waiting, sort, origin]);
  return waiting ? drawn : { sort, origin };
}
