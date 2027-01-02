// @ts-check
"use client";
/**
 * Module:   OrderSheetFold
 * Purpose:  In the order sheet, more than three lines fold into one row that
 *           says how many there are and opens on a tap, so the day and time are
 *           not a screen and a half below the heading.
 * Does NOT: price the lines (the totals under the form do), or unmount them: a
 *           folded line keeps its note.
 * Related:  components/public/OrderSheet.jsx, OrderSheetLines.jsx
 * History:  MEH-4467 (creation).
 */

import Box from "@/components/ui/Box";
import { useId, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

const FOLD_OVER = 3;

/** @param {{ count: number, names: string[], fold: boolean, show?: boolean, children: import("react").ReactNode }} props `count`: lines, `names`: the different products (four sizes are one). `fold`: off for the owner's manual order. `show`: a line has something to fix, so the lines open and stay open. */
export default function OrderSheetFold({ count, names, fold, show = false, children }) {
  const t = useTranslations("producer.detail.order_sheet");
  const [open, setOpen] = useState(false);
  if (show && !open) setOpen(true);
  const id = useId();
  const folds = fold && count > FOLD_OVER;
  return (
    <>
      {folds && (
        <Box as={Pressable} press tone="white"
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          data-testid="order-sheet-fold"
          className="flex w-full items-center justify-between gap-3 px-3 text-sm font-medium text-text"
        >
          <span className="min-w-0 truncate">{t(open ? "lines_fold_open" : "lines_fold", { count: names.length, names: names.join(", ") })}</span>
          <CaretDown size={16} aria-hidden="true" className={`shrink-0 ${open ? "rotate-180" : ""}`} />
        </Box>
      )}
      <div id={id} hidden={folds && !open}>{children}</div>
    </>
  );
}
