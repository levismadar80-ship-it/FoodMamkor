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
 *           (Wolt, Uber Eats and 10bis do the same).
 * Does NOT: price the order — the server does (product_options.choose_options).
 *           Does NOT hold the cart — ProducerDetail does (use-order-cart).
 * Related:  lib/dish-choice.js (the rules), components/public/ProductOrderBlock.jsx
 *           (picks this or ProductVariantsBlock), lib/product-variants.js::lineKey
 *           components/public/OptionGroupChoice.jsx (one group's rows)
 * History:  MEH-4572 (creation) · MEH-4821 (the group moved out, so the
 *           owner's editor shows the same one)
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import OptionGroupChoice, { ChoiceRow, Group } from "@/components/public/OptionGroupChoice";
import QuantityStepper from "@/components/public/QuantityStepper";
import { variantCap } from "@/lib/daily-stock";
import { ANY_QUANTITY, quantityRule, tooFewLeft } from "@/lib/order-quantity";
import { MAX_LINES, MAX_QTY_PER_ITEM, unitPriceAgorot } from "@/lib/order-cart";
import {
  defaultCounts,
  firstMissing,
  groupsOf,
  optionIdsOf,
  optionsAgorot,
} from "@/lib/dish-choice";
import { shekelsText } from "@/lib/product-orders";
import { lineKey, pickedOf, variantsOf } from "@/lib/product-variants";
import { useManualOrder } from "@/lib/preview-mode";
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

      {groups.map((g) => (
        <OptionGroupChoice key={g.id} group={g} counts={counts} onCounts={setCounts} sizeName={size?.name ?? null} tried={tried} />
      ))}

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
            className="flex items-center gap-1 rounded-full border border-border"
            buttonClassName={`${ROUND} text-text`}
            valueClassName="w-6 text-center tabular-nums"
            less={{ label: t("qty_less"), disabled: qty <= 1, onPress: () => setQty(qty - 1) }}
            more={{ label: t("qty_more"), disabled: qty >= maxQty, onPress: () => setQty(qty + 1) }}
          />
          <Button className="flex-1" onClick={add} data-testid="dish-add">
            {t("add", { price: shekelsText(unit * qty) })}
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
