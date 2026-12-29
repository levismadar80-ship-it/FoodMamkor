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

/** @typedef {{ id: string, name: string, price: number, cost: number | null }} SizePrice `cost` = what one of this option costs the business */
/** @typedef {{ regular: number, cost: number | null, onAddCost: () => void, sizes?: SizePrice[] | null, flavours?: SizePrice[] | null }} Margin `regular` and `cost` are of one unit, in agorot; `sizes` = the price of each option, when they have prices of their own; `flavours` = options sold at the product's price, each with its own cost */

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
  if (margin.flavours) return <OptionsLeft options={margin.flavours} afterOf={(price) => (typed === after && typed !== null && typed > 0 && typed < price ? typed : null)} onAddCost={margin.onAddCost} />;
  if (margin.cost === null) return <NoCost text={t("no_cost")} onAddCost={margin.onAddCost} />;
  // One region that stays on the page, read politely and not as an error: a
  // screen reader hears a change in it, and a loss stops nothing.
  return (
    <div role="status">
      <LeftLine result={typed === after ? leftAfterDiscount(margin.regular, typed, margin.cost) : null} percent={percent} />
    </div>
  );
}

/** @param {{ text: string, onAddCost: () => void }} props */
function NoCost({ text, onAddCost }) {
  const t = useTranslations("settings.products.discount");
  return (
    <div data-testid="discount-no-cost">
      <p className="text-xs text-fg-muted">{text}</p>
      <Button type="button" variant="text" size="sm" onClick={onAddCost} data-testid="discount-add-cost">{t("add_cost")}</Button>
    </div>
  );
}

/**
 * For a product whose options have prices of their own: each price after the
 * percent, and what is left of it.
 * @param {{ margin: Margin, percent: number, priceAfter: (regular: number, percent: number) => number }} props
 */
export function SizesAfter({ margin, percent, priceAfter }) {
  const typed = useSettled(percent);
  return <OptionsLeft options={margin.sizes ?? []} afterOf={(price) => (typed > 0 ? priceAfter(price, typed) : null)} showPrices onAddCost={margin.onAddCost} />;
}

/**
 * One line for each option: its price after the discount (`showPrices`) and
 * what is left once its cost is off. An option with no cost says nothing about
 * what is left, and the way to its cost field stands under the list.
 * @param {{ options: SizePrice[], afterOf: (price: number) => number | null, showPrices?: boolean, onAddCost: () => void }} props
 */
function OptionsLeft({ options, afterOf, showPrices = false, onAddCost }) {
  const t = useTranslations("settings.products.discount");
  const lines = options.map((o) => ({ ...o, after: afterOf(o.price) })).filter((o) => o.after !== null && (showPrices || o.cost !== null));
  return (
    <div className="space-y-1">
      <div role="status">
        {lines.length > 0 && (
          <ul className="space-y-1 text-sm text-text" data-testid="discount-sizes">
            {lines.map(({ id, name, price, cost, after }) => (
              <li key={id}>
                {showPrices ? t("size_after", { name, after: formatAgorot(after) ?? "", before: formatAgorot(price) ?? "" }) : name}
                {cost !== null && after !== null && <LeftText left={Math.floor(after - cost)} />}
              </li>
            ))}
          </ul>
        )}
      </div>
      {options.some((o) => o.cost === null) && <NoCost text={t("no_cost_options")} onAddCost={onAddCost} />}
    </div>
  );
}

/** «נשאר לכם 12» (shekels) for one option, or that nothing is left. @param {{ left: number }} props in agorot */
export function LeftText({ left }) {
  const t = useTranslations("product_variants");
  if (left > 0) return <p className="text-xs text-fg-muted" data-testid="option-left">{t("cost_left", { left: formatAgorot(left) ?? "" })}</p>;
  return <p className="text-xs text-error" data-testid="option-loss">{left === 0 ? t("cost_nothing") : t("cost_loss", { amount: formatAgorot(-left) ?? "" })}</p>;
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
