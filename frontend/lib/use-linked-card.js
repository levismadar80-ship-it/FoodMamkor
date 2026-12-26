// @ts-check
"use client";

/**
 * Module:   use-linked-card
 * Purpose:  Opens a list screen on the one card a link named (`?gb=<id>`):
 *           scrolls to it once it is drawn, focuses it, and returns the id
 *           so the page can mark it. «מה להכין» links an owner to one group buy (MEH-4462).
 * Does NOT: read the query with useSearchParams: a page that reads it needs a
 *           Suspense boundary, and this runs once after the list is drawn.
 * Related:  app/[locale]/producer/dashboard/group-buys/page.js
 */

import { useEffect, useRef } from "react";
import { openFoldsAround } from "@/lib/reveal-row";
import useQueryParam from "@/lib/use-query-param";

/**
 * @param {string} param  the query key (`gb`)
 * @param {number | null} drawn  how many cards are drawn; null while loading
 * @returns {string | null} the id the link named (null on the server and
 *          without one); the page marks the card whose id this is
 */
export default function useLinkedCard(param, drawn) {
  const linked = useQueryParam(param);
  const done = useRef(false);
  useEffect(() => {
    if (drawn === null || !linked || done.current) return;
    const card = /** @type {HTMLElement | null} */ (document.querySelector(`[data-group-buy-card="${CSS.escape(linked)}"]`));
    if (!card) return;
    done.current = true;
    openFoldsAround(card); // an ended group buy sits in a closed section
    card.scrollIntoView({ block: "start" });
    card.focus({ preventScroll: true });
    // A group buy's codes sit behind «קודי איסוף»: the link came for them.
    const codes = card.querySelector('[data-testid="group-buy-pickups-toggle"][aria-expanded="false"]');
    if (codes instanceof HTMLElement) codes.click();
  }, [drawn, linked]);
  return linked;
}
