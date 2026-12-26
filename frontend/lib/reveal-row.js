// @ts-check
"use client";

/**
 * Module:   reveal-row
 * Purpose:  Finds an owner's row again after it moved: cancelling a workshop
 *           sends its row into the closed «הסתיימו ובוטלו» section, which
 *           would take the row off the screen and the focus to <body>.
 * Does NOT: move the row (the page's split does) or read the address bar
 *           (lib/use-linked-card.js does).
 * Related:  components/dashboard/EndedSection.jsx · lib/owner-lists.js
 */

import { useEffect, useRef, useState } from "react";

/** Open every closed <details> an element sits in.
 * @param {Element} el */
export function openFoldsAround(el) {
  for (let fold = el.parentElement?.closest("details"); fold; fold = fold.parentElement?.closest("details")) {
    fold.open = true;
  }
}

/**
 * @returns {(id: string) => void} call it with the row's id in the same step
 *   that changes the list; once the list is redrawn, the element marked
 *   `data-owner-row={id}` is shown and focused.
 */
export default function useRevealRow() {
  const [target, setTarget] = useState(/** @type {{ id: string } | null} */ (null));
  const revealed = useRef(target);
  useEffect(() => {
    // Once per call: a kept page that shows again re-runs its effects.
    if (!target || revealed.current === target) return;
    const row = /** @type {HTMLElement | null} */ (document.querySelector(`[data-owner-row="${CSS.escape(target.id)}"]`));
    if (!row) return;
    revealed.current = target;
    openFoldsAround(row);
    row.scrollIntoView({ block: "nearest" });
    row.focus({ preventScroll: true });
  }, [target]);
  return (id) => setTarget({ id });
}
