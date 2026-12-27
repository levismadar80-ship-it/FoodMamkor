// @ts-check
"use client";
/**
 * Module:   DiscountLeft
 * Purpose:  Under a discount form (27/12/2026): what is left for the business
 *           from one unit at the price being typed, a warning when that is
 *           nothing or a loss, or a way to the cost field when no cost is
 *           filled. It never blocks a save: selling at a loss is the owner's call.
 * Does NOT: save anything or know which discount it is under.
 * Related:  lib/discount-margin.js (the numbers),
 *           components/dashboard/ProductDiscountField.jsx (makes `margin`).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import { leftAfterDiscount } from "@/lib/discount-margin";
import { formatAgorot } from "@/lib/money";

/** @typedef {{ regular: number, cost: number | null, onAddCost: () => void }} Margin `regular` and `cost` are of one unit, in agorot */

const SETTLE_MS = 500;

/** The value once it has stopped changing, so «2» on the way to «25» warns of nothing. @template T @param {T} value @returns {T} */
function useSettled(value) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** @param {{ margin: Margin, after: number | null, percent?: number }} props `after` = one unit's price with the discount */
export default function DiscountLeft({ margin, after, percent }) {
  const t = useTranslations("settings.products.discount");
  const typed = useSettled(after);
  if (margin.cost === null) {
    return (
      <div data-testid="discount-left-no-cost">
        <p className="text-xs text-fg-muted">{t("no_cost")}</p>
        <Button type="button" variant="text" size="sm" onClick={margin.onAddCost} data-testid="discount-add-cost">{t("add_cost")}</Button>
      </div>
    );
  }
  // One region that stays on the page, read politely and not as an error: a
  // screen reader hears a change in it, and a loss stops nothing.
  return (
    <div role="status">
      <LeftLine result={typed === after ? leftAfterDiscount(margin.regular, typed, margin.cost) : null} percent={percent} />
    </div>
  );
}

/** @param {{ result: { left: number, before: number } | null, percent?: number }} props */
function LeftLine({ result, percent }) {
  const t = useTranslations("settings.products.discount");
  if (!result) return null;
  const { left, before } = result;
  if (left <= 0) {
    return (
      <p className="text-sm text-error" data-testid="discount-loss">
        {left === 0 ? t("nothing_left") : t("loss", { amount: formatAgorot(-left) ?? "" })}
      </p>
    );
  }
  const values = { left: formatAgorot(left) ?? "", before: formatAgorot(before) ?? "" };
  return (
    <p className="text-sm text-text" data-testid="discount-left">
      {percent ? t("left_percent", { ...values, percent }) : t("left", values)}
    </p>
  );
}
