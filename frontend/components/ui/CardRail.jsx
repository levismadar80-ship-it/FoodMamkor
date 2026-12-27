// @ts-check
"use client";

/**
 * Module:   CardRail
 * Purpose:  One row of cards at every width: a finger swipes it on a phone,
 *           and on a computer three cards fill the row; when there are more,
 *           the next one peeks in and arrows bring the rest. Never a second
 *           line, never a card left out.
 * Does NOT: choose the cards or draw them; a card fills the box it gets here.
 *           Not for a page's full list of results (a grid), nor for chips
 *           (ChipScrollRow.jsx).
 * Related:  hooks/useScrollAffordance.js (the arrows);
 *           eslint-rules/structural.mjs `card-rail-owner` (a row written by
 *           hand); e2e/flows/69-viewport-parity.spec.ts (measures the rows).
 * History:  MEH-4467 (Sapir 26/12/2026: five rows were one line on a phone and
 *           two lines, or three cards out of six, on a computer).
 */

import { Children, isValidElement } from "react";
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";

/** Cards that fit across the row on a computer. */
const RAIL_COLS = 3;

// From md: three cards fill the row (gap-4 = 1rem). More than three are
// a little narrower, so the next one is cut at the edge: people miss arrows,
// and three whole cards read as «that is all» (NN/g, Illusion of Completeness).
const THIRD = "md:auto-cols-[calc((100%-2rem)/3)]";
const PEEK = "md:auto-cols-[calc((100%-2rem)/2.3)] lg:auto-cols-[calc((100%-3rem)/3.3)]";
/** @type {Record<number, string>} */
const FILLED = { 1: "md:auto-cols-[100%]", 2: "md:auto-cols-[calc((100%-1rem)/2)]" };

/**
 * @param {{
 *   children: import("react").ReactNode,
 *   colClassName?: string,
 *   fill?: boolean,
 *   className?: string,
 *   "data-testid"?: string,
 * }} props `colClassName`: a card's width below md (`auto-cols-*`) · `fill`:
 *   one or two cards share the whole row from md, instead of keeping a third
 *   each. The list is a `grid` so that a subgrid can line up the cards' text.
 */
export default function CardRail({ children, colClassName = "auto-cols-[74%] sm:max-md:auto-cols-[20rem]", fill = false, className = "", "data-testid": testId }) {
  const affordance = useScrollAffordance();
  const { scrollRef } = affordance;
  const cards = Children.toArray(children);
  const desktop = (fill && FILLED[cards.length]) || (cards.length > RAIL_COLS ? PEEK : THIRD);
  return (
    <div className={`relative ${className}`.trim()}>
      <ScrollArrows affordance={affordance} />
      {/* The p-1 / -m-1 pairs keep a card's hover and focus ring inside the
          scrollport (overflow-x clips both axes); nothing moves. */}
      <ul
        ref={scrollRef}
        data-testid={testId}
        data-card-rail=""
        className={`relative -mx-4 -my-1 grid grid-flow-col snap-x snap-proximity scroll-px-4 gap-x-3 overflow-x-auto px-4 pb-2 pt-1 scrollbar-hide md:-mx-1 md:scroll-px-1 md:gap-x-4 md:px-1 ${colClassName} ${desktop}`}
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
