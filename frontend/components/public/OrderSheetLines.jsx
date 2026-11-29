// @ts-check
"use client";
/**
 * Module:   OrderSheetLines
 * Purpose:  The list at the top of the order sheet: one line per pick, with
 *           the product's photo, its name, its unit price and the same − n +
 *           stepper as the product row, so she changes a quantity or takes a
 *           line out without closing the sheet.
 * Does NOT: hold the picks (lib/use-order-cart.js does, through `onChange`),
 *           or close the sheet when the last line goes (lib/use-order-sheet-open.js).
 *           A price that is only an estimate (weighed, or a range) is not
 *           printed here: the row on the page and the send button already say
 *           how it is worked out, and a bare number would read as exact.
 * Related:  components/public/OrderSheet.jsx, components/public/OrderStepper.jsx,
 *           components/ui/ProductThumb.jsx, lib/order-cart.js (pickedLine)
 * History:  MEH-4002 (creation: photo, unit price and stepper per line)
 */

import { useTranslations } from "next-intl";

import OrderStepper from "@/components/public/OrderStepper";
import ProductThumb from "@/components/ui/ProductThumb";
import { pickedLine } from "@/lib/order-cart";
import { variantCap } from "@/lib/daily-stock";
import { shekelsText } from "@/lib/product-orders";
import { lineKey, splitKey, variantsOf } from "@/lib/product-variants";

const THUMB_PX = 44;

/**
 * @param {{
 *   picks: Record<string, number>,
 *   byId: Map<string, any>,
 *   onChange: (key: string, qty: number) => void,
 * }} props
 */
export default function OrderSheetLines({ picks, byId, onChange }) {
  return (
    <ul className="divide-y divide-border-subtle text-sm" data-testid="order-sheet-lines">
      {Object.entries(picks).map(([key, qty]) => (
        <Line key={key} pickKey={key} qty={qty} picks={picks} byId={byId} onChange={onChange} />
      ))}
    </ul>
  );
}

/** @param {{ pickKey: string, qty: number, picks: Record<string, number>, byId: Map<string, any>, onChange: (key: string, qty: number) => void }} props */
function Line({ pickKey, qty, picks, byId, onChange }) {
  const t = useTranslations("producer.detail.order_sheet");
  const line = pickedLine(byId, pickKey);
  const product = line?.product ?? byId.get(splitKey(pickKey).productId);
  // MEH-3617: «{product} · {variant}»
  const name = line?.variant ? `${product?.name} · ${line.variant.name}` : (product?.name ?? "");
  const estimate = line ? Boolean((line.variant ?? line.product).price_is_estimate) : true;
  return (
    <li className="flex items-center gap-3 py-2" data-testid="order-sheet-line">
      <ProductThumb src={product?.image_url} name={product?.name ?? ""} px={THUMB_PX} className="w-11 h-11 rounded-lg" initialClassName="text-lg" decorative />
      <span className="flex-1 min-w-0">
        <span className="block text-text">{name}</span>
        {!estimate && line && (
          <span className="block text-xs text-fg-muted" data-testid="order-sheet-line-price">
            {t("line_price", { price: shekelsText(line.unitAgorot) })}
          </span>
        )}
      </span>
      <OrderStepper
        product={{ id: pickKey, name, in_stock: Boolean(line), left: leftFor(line, picks) }}
        qty={qty}
        onChange={onChange}
      />
    </li>
  );
}

/**
 * Daily stock: the most this line can hold, as the product row counts it —
 * a variant shares its product's limit with its sibling variants.
 * @param {ReturnType<typeof pickedLine>} line
 * @param {Record<string, number>} picks
 */
function leftFor(line, picks) {
  if (!line) return null;
  // `left` comes with the daily-stock menu and is not in the generated type.
  const product = /** @type {any} */ (line.product);
  const variant = /** @type {any} */ (line.variant);
  if (!variant) return typeof product.left === "number" ? product.left : null;
  const others = variantsOf(product).reduce(
    (sum, other) => (other.id === variant.id ? sum : sum + (picks[lineKey(product.id, other.id)] ?? 0)),
    0,
  );
  return variantCap(variant.left ?? null, product.left ?? null, others);
}
