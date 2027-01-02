// @ts-check
"use client";

/**
 * Module:   CardRail
 * Purpose:  One row of cards at every width: a finger swipes it on a phone,
 *           and on a computer four cards fit, the next one shows its edge and
 *           arrows bring the rest. Never a second line, never a card left out.
 *           It owns how wide a card is: one width on a computer however many
 *           cards there are, and two on a phone (`size`).
 * Does NOT: choose the cards or draw them; a card fills the box it gets here.
 *           Not for a page's full list of results (a grid), nor for chips
 *           (ChipScrollRow.jsx).
 * Related:  hooks/useScrollAffordance.js (the arrows);
 *           eslint-rules/structural.mjs `card-rail-owner` (a row written by
 *           hand); e2e/flows/69-viewport-parity.spec.ts (measures the rows).
 * History:  MEH-4467 (Sapir 26/12/2026: five rows were one line on a phone and
 *           two lines, or three cards out of six, on a computer) · Sapir
 *           1/1/2027: one card alone filled the whole row, and every row chose
 *           its own width.
 */

import { Children, isValidElement } from "react";
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";

// The width of a card in a page's list of four (1248px less three 1.5rem gaps),
// so a card is the same size in a row and in a list. With this row's smaller gap
// four fit and the edge of a fifth shows: people miss arrows, and whole cards
// alone read as «that is all» (NN/g, Illusion of Completeness).
const WIDE = "sm:auto-cols-[min(18.375rem,100%)]";
/** Below sm. small: two cards and the edge of a third · large: one and the edge of the next. */
const PHONE = { small: "auto-cols-[43%]", large: "auto-cols-[74%]" };

/**
 * @param {{
 *   children: import("react").ReactNode,
 *   size?: "small" | "large",
 *   className?: string,
 *   "data-testid"?: string,
 * }} props `size`: a card on a phone. Small for businesses, as in their list;
 *   large for a card that is read (an event, a recipe). The list is a `grid`
 *   so that a subgrid can line up the cards' text.
 */
export default function CardRail({ children, size = "large", className = "", "data-testid": testId }) {
  const affordance = useScrollAffordance();
  const { scrollRef } = affordance;
  const cards = Children.toArray(children);
  return (
    <div className={`relative ${className}`.trim()}>
      <ScrollArrows affordance={affordance} />
      {/* The p-1 / -m-1 pairs keep a card's hover and focus ring inside the
          scrollport (overflow-x clips both axes); nothing moves. */}
      <ul
        ref={scrollRef}
        data-testid={testId}
        data-card-rail=""
        className={`relative -mx-4 -my-1 grid grid-flow-col snap-x snap-proximity scroll-px-4 gap-x-3 overflow-x-auto px-4 pb-2 pt-1 scrollbar-hide md:-mx-1 md:scroll-px-1 md:px-1 ${PHONE[size]} ${WIDE}`}
      >
        {cards.map((card, i) => (
          <li key={isValidElement(card) && card.key != null ? card.key : i} className="min-w-0 snap-start">
            {card}
          </li>
        ))}
      </ul>
    </div>
  );
}
