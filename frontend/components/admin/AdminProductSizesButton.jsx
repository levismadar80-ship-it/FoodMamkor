// @ts-check
"use client";

/**
 * Module:   AdminProductSizesButton
 * Purpose:  «אפשרויות» on one product row of the admin edit page: opens the
 *           owner's own sizes editor (ProductVariantsField) inline, so the
 *           admin can fix a product whose sizes sit only in its description
 *           (Yamit's «מארז 6 / מארז 8», MEH-4554) on any page, owned or not.
 * Touches:  PUT /products/{product_id}/variants (product_variants.py, owner
 *           or admin, 60/hour), via ProductVariantsField.
 * Does NOT: change the product's name, description or price (the rename
 *           button and the price route do), or add new copy: the button
 *           reuses product_variants.list_title and the editor's own strings.
 * Related:  components/dashboard/ProductVariantsField.jsx (the editor),
 *           components/admin/DraftProductsPanel.jsx and
 *           components/admin/AdminProductImagesPanel.jsx (the hosts).
 * History:  MEH-4554 (creation, Topaz 11/12/2026).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import ProductVariantsField from "@/components/dashboard/ProductVariantsField";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @param {{
 *   product: { id: string, name: string,
 *     variants?: { id: string, name: string, price_agorot?: number | null, in_stock: boolean }[] },
 *   onSaved: (variants: any[], saved: any) => void, // `saved`: the options and the discounts as they stand now
 * }} props
 */
export default function AdminProductSizesButton({ product, onSaved }) {
  const { id: productId, name } = product;
  const variants = product.variants || [];
  const t = useTranslations("product_variants");
  const [open, setOpen] = useState(false);
  const label = t("list_title");
  const count = variants.length;
  const text = count > 0 ? `${label} (${count})` : label;
  const editorId = `admin-product-sizes-${productId}`;
  // The editor stays mounted while closed (`hidden`), so sizes typed and not
  // yet saved survive closing and reopening the row. Callers render this
  // last in the row, so the full-width editor wraps under every button
  // without a CSS reorder (VisualOrderGuard, MEH-2747).
  return (
    <>
      <Button
        type="button"
        variant="outlined"
        size="sm"
        data-testid="admin-product-sizes"
        aria-expanded={open}
        aria-controls={editorId}
        aria-label={`${text}: ${name}`}
        onClick={() => setOpen((o) => !o)}
      >
        {uiNames(text)}
      </Button>
      <div id={editorId} className="basis-full" hidden={!open} data-testid="admin-product-sizes-editor">
        <ProductVariantsField productId={productId} variants={variants} onSaved={onSaved} />
      </div>
    </>
  );
}
