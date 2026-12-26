// @ts-check
"use client";

/**
 * Module:   FactRows
 * Purpose:  One group of shop facts on /freshness/confirm: the first rows, the
 *           rest on a tap.
 * Related:  ./ShopFacts.jsx · components/ui/ShowMore.jsx
 * History:  MEH-4467.
 */

import { useState } from "react";
import HoursText from "@/components/HoursText";
import ShowMore from "@/components/ui/ShowMore";

// The button is gone after the tap, so the first new row takes the focus.
const focusRow = (/** @type {HTMLElement | null} */ el) => el?.focus();

/**
 * One group of shop facts: the first rows, the rest on a tap (MEH-4467). A
 * group one row over the limit shows whole: «ועוד 1» takes the same room.
 * @param {{ lines: string[], shown: number, moreLabel: string }} props
 */
export default function FactRows({ lines, shown, moreLabel }) {
  const [open, setOpen] = useState(false);
  const all = open || lines.length <= shown + 1;
  return (
    <>
      {(all ? lines : lines.slice(0, shown)).map((line, i) => (
        <dd key={i} ref={open && i === shown ? focusRow : undefined} tabIndex={open && i === shown ? -1 : undefined} className="mt-1 text-text break-words outline-none"><HoursText text={line} /></dd>
      ))}
      {!all && (
        <dd><ShowMore size="inline" label={moreLabel} onClick={() => setOpen(true)} data-testid="freshness-more" /></dd>
      )}
    </>
  );
}
