// @ts-check
"use client";
/**
 * Module:   OptionGroupChoice
 * Purpose:  One add-on group as customers choose from it: its name and rule,
 *           and a row per option (one pick = radio, several = checkboxes, more
 *           than one of an option = − n +).
 * Does NOT: hold what was picked; the caller does.
 * Used by:  components/public/DishChoiceBlock.jsx (the product sheet) ·
 *           components/dashboard/options/OptionGroupPreview.jsx (the owner sees
 *           the same rows while she edits the group)
 * Related:  lib/dish-choice.js (the rules)
 * History:  MEH-4821 (taken out of DishChoiceBlock.jsx, MEH-4572)
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import WasPrice from "@/components/WasPrice";
import Checkbox from "@/components/ui/Checkbox";
import QuantityStepper from "@/components/public/QuantityStepper";
import { optionPrice, pickedIn, tapOption } from "@/lib/dish-choice";
import { orderSumText, shekelsText } from "@/lib/product-orders";
import { MARKET } from "@/lib/site-region";

const ROUND = "w-11 h-11 flex items-center justify-center rounded-full focus-ring disabled:opacity-50";

/**
 * @param {{
 *   group: import("@/lib/dish-choice").MenuGroup,
 *   counts: import("@/lib/dish-choice").Counts,
 *   onCounts: (next: import("@/lib/dish-choice").Counts) => void,
 *   sizeName?: string | null,
 *   tried?: boolean,
 * }} props tried: «הוספה» was pressed, so a group that still needs a pick says so
 */
export default function OptionGroupChoice({ group: g, counts, onCounts, sizeName = null, tried = false }) {
  const t = useTranslations("dish_choice");
  const tCart = useTranslations("producer.detail.order_cart");
  const uid = useId();
  const many = (g.max_per_option ?? 1) > 1;
  // One pick that may stay empty is a checkbox that swaps: a radio can
  // never be cleared, so a mis-tap on a paid extra would stick.
  const radio = g.max_select === 1 && !many && g.min_select > 0;
  const full = pickedIn(g, counts) >= g.max_select;
  return (
    <Group
      id={g.id}
      legend={g.name}
      missingId={`${uid}-m-${g.id}`}
      rule={ruleText(t, g)}
      required={g.min_select > 0}
      missing={tried && pickedIn(g, counts) < g.min_select}
    >
      {g.options.map((o) => {
        const n = counts[o.id] ?? 0;
        const price = optionPrice(o, sizeName);
        const priceId = `${uid}-p-${o.id}`;
        if (many) {
          return (
            <ChoiceRow key={o.id} soldOut={!o.in_stock} price={price} priceId={priceId}>
              <span className="flex-1">{o.name}</span>
              <QuantityStepper
                value={n}
                label={o.name}
                describedBy={priceId}
                testId="dish-option-stepper"
                buttonClassName={`${ROUND} text-text`}
                valueClassName="w-5 text-center tabular-nums"
                less={{ label: tCart("remove_one", { name: o.name }), disabled: n === 0, onPress: () => onCounts(tapOption(g, counts, { id: o.id, step: -1 })) }}
                more={{ label: tCart("add_one", { name: o.name }), disabled: !o.in_stock || full || n >= (g.max_per_option ?? 1), onPress: () => onCounts(tapOption(g, counts, { id: o.id, step: 1 })) }}
              />
            </ChoiceRow>
          );
        }
        if (radio) {
          return (
            <ChoiceRow key={o.id} soldOut={!o.in_stock} price={price} priceId={priceId}>
              <Checkbox
                radio
                className="flex-1"
                name={`${uid}-${g.id}`}
                checked={n > 0}
                disabled={!o.in_stock}
                aria-describedby={priceId}
                onChange={() => onCounts(tapOption(g, counts, { id: o.id, step: 1 }))}
                data-testid="dish-option"
              >
                {o.name}
              </Checkbox>
            </ChoiceRow>
          );
        }
        return (
          <ChoiceRow key={o.id} soldOut={!o.in_stock} price={price} priceId={priceId}>
            <Checkbox
              className="flex-1"
              checked={n > 0}
              disabled={!o.in_stock || (n === 0 && full && g.max_select !== 1)}
              aria-describedby={priceId}
              onChange={() => onCounts(tapOption(g, counts, { id: o.id, step: n > 0 ? -1 : 1 }))}
              data-testid="dish-option"
            >
              {o.name}
            </Checkbox>
          </ChoiceRow>
        );
      })}
    </Group>
  );
}

/**
 * The group's rule as people read it.
 * @param {(key: string, values?: any) => string} t
 * @param {import("@/lib/dish-choice").MenuGroup} g
 */
function ruleText(t, g) {
  if (g.min_select === g.max_select) return g.max_select === 1 ? t("pick_one") : t("pick_exact", { count: g.max_select });
  if (g.min_select === 0) return t("pick_up_to", { max: g.max_select });
  return t("pick_range", { min: g.min_select, max: g.max_select });
}

/**
 * @param {{ id: string, legend: string, rule: string, required: boolean, missing: boolean, missingId: string, children: React.ReactNode }} props
 */
export function Group({ id, legend, rule, required, missing, missingId, children }) {
  const t = useTranslations("dish_choice");
  return (
    <fieldset
      data-group={id}
      aria-describedby={missing ? missingId : undefined}
      className={`rounded-xl p-3 -mx-3 ${missing ? "bg-error-subtle ring-1 ring-error" : ""}`}
      data-testid="dish-group"
    >
      <legend className="contents">
        <span className="flex items-baseline justify-between gap-3 w-full">
          <span className="font-medium text-text">{legend}</span>
          <span className={`text-xs shrink-0 ${missing ? "text-error font-medium" : "text-fg-muted"}`}>
            {required ? t("required") : t("optional")}
          </span>
        </span>
        <span className="block text-xs text-fg-muted mt-0.5">{rule}</span>
      </legend>
      {missing && (
        <p id={missingId} className="text-sm text-error mt-1" data-testid="dish-group-missing">
          {t("missing")}
        </p>
      )}
      <div className="mt-1 divide-y divide-border-subtle">{children}</div>
    </fieldset>
  );
}

/**
 * One option: the control and its name at the start, the price (or «אזל
 * להיום») at the end.
 * @param {{ soldOut: boolean, price: number, was?: number | null, priceId: string, priceIsTotal?: boolean, children: React.ReactNode }} props
 */
export function ChoiceRow({ soldOut, price, was = null, priceId, priceIsTotal = false, children }) {
  const tCart = useTranslations("producer.detail.order_cart");
  // The «+» stays on its number (isolated, left-to-right); the currency sign
  // follows the page's direction, as in every price (24/12).
  const priceText = priceIsTotal ? (
    orderSumText(price)
  ) : price > 0 ? (
    <>
      <bdi dir="ltr">+{shekelsText(price)}</bdi>
      {`\u00A0${MARKET.currencySymbol}`}
    </>
  ) : null;
  return (
    <div className={`flex items-center gap-3 min-h-touch py-1 ${soldOut ? "text-fg-muted" : "text-text"}`} data-testid="dish-choice-row">
      {children}
      <span id={priceId} className="ms-auto text-sm shrink-0">
        {soldOut ? tCart("sold_out") : priceText}
        {!soldOut && was ? <>{" "}<WasPrice agorot={was} /></> : null}
      </span>
    </div>
  );
}
