// @ts-check
"use client";
/**
 * Module:   ProductPreview
 * Purpose:  A product in the owner's form as it will stand on her page: the
 *           same row, or the same photo card when every product of hers has a
 *           photo. Each one sits above a save button and shows what that
 *           button will publish (the product, or the discount being typed).
 * States:   nothing to show yet (no name, a discount that is not lower) = null.
 * Does NOT: build the product (lib/product-preview.js) or show what depends on
 *           orders: «הוספה», «הכי מוזמן».
 * Related:  producer/[id]/components/ProductListRow.jsx · ProductPhotoGrid.jsx ·
 *           components/dashboard/CustomerPreview.jsx
 * History:  MEH-4821 (creation; Sapir approved it 01/01/2027)
 */
import { createContext, useContext, useState } from "react";

import ProductListRow from "@/app/[locale]/producer/[id]/components/ProductListRow";
import ProductPhotoGrid, { photoGridFits } from "@/app/[locale]/producer/[id]/components/ProductPhotoGrid";
import CustomerPreview from "@/components/dashboard/CustomerPreview";

/** The owner's products: they decide whether her page shows rows or photos. */
export const ShopProducts = createContext(/** @type {any[]} */ ([]));

const NONE = new Set();

/** The list as it will be with this product in it. @param {any[]} shop @param {any} product */
function shopWith(shop, product) {
  const shown = shop.filter((p) => !p.hidden_by_admin_at);
  return shown.some((p) => p.id === product.id) ? shown.map((p) => (p.id === product.id ? product : p)) : [...shown, product];
}

/** @param {{ product: any, testId?: string }} props */
export default function ProductPreview({ product, testId = "product-preview" }) {
  const shop = useContext(ShopProducts);
  const [failed, setFailed] = useState("");
  if (!product) return null;
  const list = shopWith(shop, product);
  const common = { orderCart: null, producerId: "", inPreview: true, mostOrdered: NONE, sharedEstimates: [], rowTestId: `${testId}-row` };
  return (
    <CustomerPreview testId={testId}>
      <div className="rounded-md bg-surface p-3">
        {photoGridFits(list) ? (
          <ProductPhotoGrid {...common} products={[product]} alone={list.length === 1} />
        ) : (
          <ProductListRow {...common} product={product} canOrder={false} anyPhoto={list.some((p) => p.image_url)}
            photoFailed={failed === product.image_url} onPhotoFail={() => setFailed(product.image_url)} />
        )}
      </div>
    </CustomerPreview>
  );
}
