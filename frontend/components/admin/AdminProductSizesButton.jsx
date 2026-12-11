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

/**
 * @param {{
 *   product: { id: string, name: string,
 *     variants?: { id: string, name: string, price_agorot?: number | null, in_stock: boolean }[] },
 *   onSaved: (variants: any[]) => void,
 * }} props
 */
export default function AdminProductSizesButton({ product, onSaved }) {
  const { id: productId, name } = product;
  const variants = product.variants || [];
  const t = useTranslations("product_variants");
  const [open, setOpen] = useState(false);
  const label = t("list_title");
  const count = variants.length;
  return (
    <>
      <Button
        type="button"
        variant="outlined"
        size="sm"
        data-testid="admin-product-sizes"
        aria-expanded={open}
        aria-label={`${label}: ${name}`}
        onClick={() => setOpen((o) => !o)}
      >
        {count > 0 ? `${label} (${count})` : label}
      </Button>
      {open && (
        <div className="basis-full" data-testid="admin-product-sizes-editor">
          <ProductVariantsField productId={productId} variants={variants} onSaved={onSaved} />
        </div>
      )}
    </>
  );
}
