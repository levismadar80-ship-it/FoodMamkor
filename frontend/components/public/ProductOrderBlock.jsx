// @ts-check
"use client";
/**
 * Module:   ProductOrderBlock
 * Purpose:  In the product sheet, how a product is added to the order: a dish
 *           with add-on groups gets DishChoiceBlock (size, add-ons, quantity,
 *           one «הוספה»); any other product keeps ProductVariantsBlock (a
 *           stepper per size), as before (MEH-4572).
 * Does NOT: render anything of its own; does NOT hold the cart.
 * Related:  components/public/ProductSheet.jsx (the host),
 *           components/public/DishChoiceBlock.jsx, ProductVariantsBlock.jsx
 * History:  MEH-4572 (creation)
 */

import DishChoiceBlock from "@/components/public/DishChoiceBlock";
import ProductVariantsBlock from "@/components/public/ProductVariantsBlock";
import { hasOptions } from "@/lib/dish-choice";

/**
 * @param {{ product: any, orderable?: any, picks?: Record<string, number>, onChange?: (key: string, qty: number) => void }} props
 */
export default function ProductOrderBlock({ product, orderable = null, picks = {}, onChange }) {
  if (orderable && onChange && hasOptions(orderable)) {
    return <DishChoiceBlock key={orderable.id} product={product} orderable={orderable} picks={picks} onChange={onChange} />;
  }
  return <ProductVariantsBlock product={product} orderable={orderable} picks={picks} onChange={onChange} />;
}
