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

import { Plus } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { PHOTO_ADD, PHOTO_CHIP } from "@/components/ui/overlay-icon-button";
import OrderStepper from "@/components/public/OrderStepper";
import RestockControl from "@/components/public/RestockControl";  // MEH-4000 follow-up
import { lineKey, needsChoice, pickedOf, variantsOf } from "@/lib/product-variants";
import { hasOptions } from "@/lib/dish-choice"; // MEH-4572

/**
 * MEH-4692: where a product is added to the order — the one rule the product
 * row and the product sheet both read, so they cannot disagree again (the
 * sheet once ended on «שאלו בוואטסאפ» while the row had «הוספה»).
 * true  → in the sheet: a size, a flavour or an add-on has to be chosen
 *         (ProductOrderBlock, one «הוספה» per choice); the row says «בחירה».
 * false → the product itself, with the stepper below, in the row and at the
 *         foot of the sheet alike.
 * @param {any} orderable the product as the order menu has it
 */
export function addedInSheet(orderable) {
  return needsChoice(orderable) || hasOptions(orderable);
}

/**
 * @param {{
 *   orderable: { id: string, name: string, in_stock: boolean, variants?: { id: string, in_stock: boolean }[] },
 *   picks: Record<string, number>,
 *   onChange: (key: string, qty: number) => void,
 *   onChoose: () => void,
 *   producerId?: string,
 *   onPhoto?: boolean,
 *   main?: boolean,
 * }} props `main`: the one button of the product sheet, filled; `onPhoto`: drawn on the product's photo (ProductPhotoGrid.jsx)
 */
export default function RowOrderControl({ orderable, picks, onChange, onChoose, producerId, onPhoto = false, main = false }) {
  const t = useTranslations("product_variants");
  const variants = variantsOf(orderable);
  const restock = <RestockControl producerId={producerId} productId={orderable.id} productName={orderable.name} />;
  const soldOut = onPhoto ? <span className="block rounded-lg bg-surface px-3 py-2 shadow-sm">{restock}</span> : restock;
  // MEH-4572: a dish with add-ons is chosen in the sheet, like a size.
  if (!addedInSheet(orderable)) {
    // 0 variants: the product itself. 1 variant: that variant, with no choice.
    const only = variants[0];
    const key = lineKey(orderable.id, only?.id);
    const inStock = orderable.in_stock && (only ? only.in_stock : true);
    // Daily stock: the variant's `left` already counts the product's limit.
    const left = /** @type {any} */ (only ?? orderable).left ?? null;
    // MEH-4000 follow-up: marked out by the owner, nothing in the cart →
    // «לעדכן אותי». With some already picked, the stepper stays for «−».
    if (!inStock && !(picks[key] ?? 0)) return soldOut;
    return (
      <OrderStepper
        product={{ id: key, name: orderable.name, in_stock: inStock, left }}
        qty={picks[key] ?? 0}
        onChange={onChange}
        onPhoto={onPhoto}
        main={main}
      />
    );
  }
  if (!orderable.in_stock) return soldOut;
  const chosen = pickedOf(picks, orderable.id);
  if (onPhoto) {
    return (
      <span className="flex items-center gap-1.5">
        {chosen > 0 && (
          <span className={`text-xs text-fg-muted ${PHOTO_CHIP}`} data-testid="order-chosen">{t("chosen", { count: chosen })}</span>
        )}
        <IconButton className={PHOTO_ADD} label={`${t("choose")} ${orderable.name}`} data-testid="order-choose" onClick={onChoose}>
          <Plus size={20} weight="bold" aria-hidden="true" />
        </IconButton>
      </span>
    );
  }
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
