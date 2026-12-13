// @ts-check
"use client";
/**
 * Module:   RowOrderControl
 * Purpose:  What sits at the inline end of a product row on a business page
 *           that takes orders: the «הוספה» stepper, or — for a product with
 *           two or more sizes or flavours — «בחירה», which opens the product
 *           sheet where each variant has its own «הוספה» (MEH-3617).
 * Does NOT: hold state — ProducerDetail owns the picks (lib/use-order-cart.js).
 * Related:  components/public/OrderStepper.jsx, components/public/
 *           ProductVariantsBlock.jsx, lib/product-variants.js
 * History:  MEH-3617 (creation); MEH-4000 follow-up 29/11 (a product the
 *           owner marked out shows «לעדכן אותי», RestockControl.jsx)
 */

import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import OrderStepper from "@/components/public/OrderStepper";
import RestockControl from "@/components/public/RestockControl";  // MEH-4000 follow-up
import { lineKey, needsChoice, pickedOf, variantsOf } from "@/lib/product-variants";
import { hasOptions } from "@/lib/dish-choice"; // MEH-4572

/**
 * @param {{
 *   orderable: { id: string, name: string, in_stock: boolean, variants?: { id: string, in_stock: boolean }[] },
 *   picks: Record<string, number>,
 *   onChange: (key: string, qty: number) => void,
 *   onChoose: () => void,
 *   producerId?: string,
 * }} props
 */
export default function RowOrderControl({ orderable, picks, onChange, onChoose, producerId }) {
  const t = useTranslations("product_variants");
  const variants = variantsOf(orderable);
  // MEH-4572: a dish with add-ons is chosen in the sheet, like a size.
  if (!needsChoice(orderable) && !hasOptions(orderable)) {
    // 0 variants: the product itself. 1 variant: that variant, with no choice.
    const only = variants[0];
    const key = lineKey(orderable.id, only?.id);
    const inStock = orderable.in_stock && (only ? only.in_stock : true);
    // Daily stock: the variant's `left` already counts the product's limit.
    const left = /** @type {any} */ (only ?? orderable).left ?? null;
    // MEH-4000 follow-up: marked out by the owner, nothing in the cart →
    // «לעדכן אותי». With some already picked, the stepper stays for «−».
    if (!inStock && !(picks[key] ?? 0)) {
      return <RestockControl producerId={producerId} productId={orderable.id} productName={orderable.name} />;
    }
    return (
      <OrderStepper
        product={{ id: key, name: orderable.name, in_stock: inStock, left }}
        qty={picks[key] ?? 0}
        onChange={onChange}
      />
    );
  }
  if (!orderable.in_stock) {
    return <RestockControl producerId={producerId} productId={orderable.id} productName={orderable.name} />;
  }
  const chosen = pickedOf(picks, orderable.id);
  return (
    <span className="flex flex-col items-center gap-0.5">
      <Button variant="outlined" size="sm" data-testid="order-choose" onClick={onChoose}>
        {t("choose")}
        <span className="sr-only"> {orderable.name}</span>
      </Button>
      {chosen > 0 && (
        <span className="text-xs text-fg-muted" data-testid="order-chosen">
          {t("chosen", { count: chosen })}
        </span>
      )}
    </span>
  );
}
