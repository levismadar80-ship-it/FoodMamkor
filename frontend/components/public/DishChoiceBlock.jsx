// @ts-check
"use client";
/**
 * Module:   DishChoiceBlock
 * Purpose:  In the product sheet, a dish with add-on groups (MEH-4572): the
 *           size when there are two or more, each group (one pick = radio,
 *           several = checkboxes, more than one of an option = − n +), the
 *           quantity, and one «הוספה להזמנה · X שקלים» that shows the full price.
 *           Free options the owner marked «מסומנת מראש» start picked. A tap on
 *           «הוספה» with a required group still empty marks that group and
 *           moves to it, instead of a disabled button that says nothing
 *           (Wolt, Uber Eats and 10bis do the same). Until then the button
 *           says how many picks are left, with the price (DoorDash).
 * Does NOT: price the order — the server does (product_options.choose_options).
 *           Does NOT hold the cart — ProducerDetail does (use-order-cart).
 * Related:  lib/dish-choice.js (the rules), components/public/ProductOrderBlock.jsx
 *           (picks this or ProductVariantsBlock), lib/product-variants.js::lineKey
 * History:  MEH-4572 (creation); MEH-4572 follow-up 27/12 («נשארה בחירה
 *           אחת» on the button, Sapir's OK)
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import WasPrice from "@/components/WasPrice";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import Checkbox from "@/components/ui/Checkbox";
import QuantityStepper from "@/components/public/QuantityStepper";
import { variantCap } from "@/lib/daily-stock";
import { ANY_QUANTITY, quantityRule, tooFewLeft } from "@/lib/order-quantity";
import { MAX_LINES, MAX_QTY_PER_ITEM, unitPriceAgorot } from "@/lib/order-cart";
import {
  defaultCounts,
  firstMissing,
  groupsOf,
  optionIdsOf,
  optionPrice,
  optionsAgorot,
  pickedIn,
  picksLeft,
  tapOption,
} from "@/lib/dish-choice";
import { orderSumText, shekelsText } from "@/lib/product-orders";
import { lineKey, pickedOf, variantsOf } from "@/lib/product-variants";
import { useManualOrder } from "@/lib/preview-mode";
import { MARKET } from "@/lib/site-region";
import { useStuckRowRoom } from "@/lib/use-stuck-row-room";
import { scrollBehavior } from "@/lib/reduced-motion";

const ROUND = "w-11 h-11 flex items-center justify-center rounded-full focus-ring disabled:opacity-50";

/**
 * @param {{
 *   product: { id: string, name: string },
 *   orderable: any,
 *   picks: Record<string, number>,
 *   onChange: (key: string, qty: number) => void,
 * }} props
 */
export default function DishChoiceBlock({ product, orderable, picks, onChange }) {
  const t = useTranslations("dish_choice");
  const tCart = useTranslations("producer.detail.order_cart");
  const manual = useManualOrder();
  const uid = useId();
  const groups = groupsOf(orderable);
  const sizes = variantsOf(orderable);
  const [sizeId, setSizeId] = useState(/** @type {string | null} */ (sizes.length === 1 ? sizes[0].id : null));
  const [counts, setCounts] = useState(() => defaultCounts(groups));
  const [qty, setQty] = useState(1);
  const [tried, setTried] = useState(false);
  const [added, setAdded] = useState("");
  // A new node per message, so a screen reader announces «נוסף» again when
  // the same dish is added twice in a row (same text, batched state).
  const [addedN, setAddedN] = useState(0);
  const root = useRef(/** @type {HTMLElement | null} */ (null));
  const row = useRef(/** @type {HTMLDivElement | null} */ (null));
  const tallRow = useStuckRowRoom(row);

  const size = sizes.find((s) => s.id === sizeId) ?? null;
  // Before a size is picked: the lowest one, never a price no size has.
  const open = sizes.filter((s) => s.in_stock);
  const base = size?.price_agorot ?? (open.length ? Math.min(...open.map((s) => s.price_agorot)) : unitPriceAgorot(orderable));
  const unit = base + optionsAgorot(groups, counts, size?.name ?? null);
  const room = roomFor(orderable, size, picks);
  const rule = manual ? ANY_QUANTITY : quantityRule(orderable);
  const soldOut = !orderable.in_stock || room === 0 || (rule.least > 1 && pickedOf(picks, orderable.id) === 0 && tooFewLeft(orderable, rule));
  const maxQty = Math.min(room ?? MAX_QTY_PER_ITEM, MAX_QTY_PER_ITEM);
  // What the button still waits for: an unpicked size counts as one.
  const left = (sizes.length > 1 && !size ? 1 : 0) + picksLeft(groups, counts);

  const add = () => {
    setAddedN((x) => x + 1);
    const missingSize = sizes.length > 1 && !size;
    const missing = firstMissing(groups, counts);
    if (missingSize || missing) {
      setTried(true);
      setAdded(""); // «נוסף» of the dish before, beside «חסר», would be untrue.
      const target = root.current?.querySelector(`[data-group="${missingSize ? "size" : missing?.id}"]`);
      target?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
      // A stepper group has buttons and no input.
      /** @type {HTMLElement | null | undefined} */ (target?.querySelector("input:not(:disabled), button:not(:disabled)"))?.focus({ preventScroll: true });
      return;
    }
    const key = lineKey(product.id, size?.id ?? null, optionIdsOf(groups, counts));
    const have = picks[key] ?? 0;
    // The cart refuses a line past MAX_LINES and a quantity past the per-line
    // cap (lib/order-cart.js::setQty); say so instead of «נוסף».
    if (!have && Object.keys(picks).length >= MAX_LINES) return setAdded(t("cart_full", { max: MAX_LINES }));
    const n = Math.min(qty, maxQty, MAX_QTY_PER_ITEM - have);
    if (n <= 0) return setAdded(t("line_full"));
    onChange(key, have + n);
    setAdded(t("added", { count: n, name: product.name }));
    setCounts(defaultCounts(groups));
    setQty(1);
    setTried(false);
  };

  return (
    <section ref={root} aria-label={t("title", { name: product.name })} className="flex flex-col gap-1" data-testid="dish-choice">
      {sizes.length > 1 && (
        <Group
          id="size"
          legend={t("size")}
          missingId={`${uid}-m-size`}
          rule={t("pick_one")}
          required
          missing={tried && !size}
        >
          {sizes.map((s) => (
            <ChoiceRow key={s.id} soldOut={!s.in_stock} price={s.price_agorot} was={s.regular_agorot} priceIsTotal priceId={`${uid}-p-${s.id}`}>
              <Checkbox
                radio
                className="flex-1"
                name={`${uid}-size`}
                checked={sizeId === s.id}
                disabled={!s.in_stock}
                aria-describedby={`${uid}-p-${s.id}`}
                onChange={() => setSizeId(s.id)}
                data-testid="dish-size"
              >
                {s.name}
              </Checkbox>
            </ChoiceRow>
          ))}
        </Group>
      )}

      {groups.map((g) => {
        const many = (g.max_per_option ?? 1) > 1;
        // One pick that may stay empty is a checkbox that swaps: a radio can
        // never be cleared, so a mis-tap on a paid extra would stick.
        const radio = g.max_select === 1 && !many && g.min_select > 0;
        const full = pickedIn(g, counts) >= g.max_select;
        return (
          <Group
            key={g.id}
            id={g.id}
            legend={g.name}
            missingId={`${uid}-m-${g.id}`}
            rule={ruleText(t, g)}
            required={g.min_select > 0}
            missing={tried && pickedIn(g, counts) < g.min_select}
          >
            {g.options.map((o) => {
              const n = counts[o.id] ?? 0;
              const price = optionPrice(o, size?.name ?? null);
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
                      less={{ label: tCart("remove_one", { name: o.name }), disabled: n === 0, onPress: () => setCounts(tapOption(g, counts, { id: o.id, step: -1 })) }}
                      more={{ label: tCart("add_one", { name: o.name }), disabled: !o.in_stock || full || n >= (g.max_per_option ?? 1), onPress: () => setCounts(tapOption(g, counts, { id: o.id, step: 1 })) }}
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
                      onChange={() => setCounts(tapOption(g, counts, { id: o.id, step: 1 }))}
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
                    onChange={() => setCounts(tapOption(g, counts, { id: o.id, step: n > 0 ? -1 : 1 }))}
                    data-testid="dish-option"
                  >
                    {o.name}
                  </Checkbox>
                </ChoiceRow>
              );
            })}
          </Group>
        );
      })}

      {/* Sticky at the bottom of the sheet's scroll, so the price and «הוספה»
          stay in view while she goes through long groups (Wolt, 10bis). */}
      <div ref={row} className={`${tallRow ? "static" : "sticky"} bottom-0 -mx-4 mt-2 border-t border-border-subtle bg-surface px-4 pt-3 pb-1`}>
      {soldOut ? (
        <p className="text-sm text-fg-muted" data-testid="dish-sold-out">
          {orderable.in_stock ? tCart("sold_out_days") : tCart("sold_out")}
        </p>
      ) : (
        <div className="flex items-center gap-3">
          <QuantityStepper
            value={qty}
            label={t("qty")}
            testId="dish-qty"
            className={`${surfaceLook("line", "round")} flex items-center gap-1`}
            buttonClassName={`${ROUND} text-text`}
            valueClassName="w-6 text-center tabular-nums"
            less={{ label: t("qty_less"), disabled: qty <= 1, onPress: () => setQty(qty - 1) }}
            more={{ label: t("qty_more"), disabled: qty >= maxQty, onPress: () => setQty(qty + 1) }}
          />
          {/* !px-3: the one-pick label with a 2-digit price fits one line on a 375 phone
              (218px of text, 207px inside the default padding). */}
          <Button className="flex-1 !px-3" onClick={add} data-testid="dish-add">
            {/* While a required pick is missing the button says how many are
                left, beside the price, and stays tappable: a tap still moves
                to the first missing group (DoorDash, 27/12). One inline span,
                so a narrow phone wraps the words and the price moves whole with its sign. */}
            {left > 0 ? (
              <span>
                {t("left", { count: left })}{" "}
                <span className="whitespace-nowrap">{t("left_price", { price: shekelsText(unit * qty) })}</span>
              </span>
            ) : (
              t("add", { price: shekelsText(unit * qty) })
            )}
          </Button>
        </div>
      )}
      <p role="status" className="text-sm text-text min-h-5 mt-1" data-testid="dish-added">
        <span key={addedN}>{added}</span>
      </p>
      </div>
    </section>
  );
}

/**
 * The most units one more line of this size can take today: the size's own
 * room and the dish's, less what the cart already holds. null = no limit.
 * @param {any} orderable
 * @param {any} size
 * @param {Record<string, number>} picks
 */
function roomFor(orderable, size, picks) {
  const all = pickedOf(picks, orderable.id);
  if (!size) return typeof orderable.left === "number" ? Math.max(0, orderable.left - all) : null;
  const own = typeof size.left === "number" ? Math.max(0, size.left - pickedOf(picks, orderable.id, size.id)) : null;
  return variantCap(own, orderable.left ?? null, all);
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
function Group({ id, legend, rule, required, missing, missingId, children }) {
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
function ChoiceRow({ soldOut, price, was = null, priceId, priceIsTotal = false, children }) {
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
