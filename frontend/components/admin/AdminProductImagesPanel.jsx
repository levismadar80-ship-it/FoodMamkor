// @ts-check
"use client";

/**
 * Module:   AdminProductImagesPanel
 * Purpose:  On the admin edit page of a page whose products the admin may not
 *           edit (a page with an owner, or a pending / rejected one), list
 *           its products with the photo button, so the admin can add the
 *           photos the owner sent (Sandra, 19.11). MEH-3943: the price per
 *           row; MEH-3926: hide a product from the page, or show it again.
 * Touches:  POST /upload/product-image/{product_id}, via AdminProductImageButton.
 * Does NOT: render for a draft or an ownerless live / hidden page (DraftProductsPanel
 *           carries the same button there, MEH-4286), render with 0 products (nothing to put a photo on — the
 *           catalog import above is where products come from), or add, edit
 *           or delete a product, or rename it (that is the owner's
 *           dashboard; hiding is the admin's reversible way out). Its sizes,
 *           though, the admin may fix (MEH-4554, AdminProductSizesButton).
 * History:  MEH-3456 (creation). MEH-3977: «מבית» picker per row
 *           (AdminProductSourcePicker). MEH-4554: sizes per row.
 */

import { useState } from "react";
import { useSeededState } from "@/lib/use-seeded-state";
import { useTranslations } from "next-intl";
import AdminProductImageButton from "@/components/admin/AdminProductImageButton";
import { AdminProductSummary, AdminProductLiveControls } from "@/components/admin/AdminProductRowParts"; // MEH-3926
import AdminProductSizesButton from "@/components/admin/AdminProductSizesButton";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading"; // MEH-4554

/** @type {any[]} */
const NO_PRODUCTS = [];

/**
 * @param {{ producerId: string, onListChange?: (update: (list: any[]) => any[]) => void, initialProducts?: Array<{ id: string, name: string, image_url?: string | null,
 *   source_producer?: { name: string, slug: string } | null, price_min?: string | number | null,
 *   price_max?: string | number | null, price_unit?: string,
 *   hidden_by_admin_at?: string | null,
 *   variants?: { id: string, name: string, price_agorot?: number | null, in_stock: boolean }[] }> }} props
 */
export default function AdminProductImagesPanel({ producerId, initialProducts = NO_PRODUCTS, onListChange }) {
  const tProducts = useTranslations("settings.products");
  // A new list from the page (approved imports) replaces the rows.
  const [products, setRows] = useSeededState(initialProducts, () => initialProducts);
  /** @param {(list: any[]) => any[]} change */
  const setProducts = (change) => {
    setRows(change);
    onListChange?.(change);
  };

  // 0 products → no panel (see header). 1 or many → one row each.
  if (products.length === 0) return null;

  /** @param {string} id @param {object} patch */
  const update = (id, patch) =>
    setProducts((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <Card as="section" padding="wide"
      data-testid="admin-product-images-panel"
      className="mb-6 max-w-4xl"
    >
      <Heading level={2} size={3} className="mb-2 text-primary">{tProducts("section_heading")}</Heading>
      <ul className="divide-y divide-border">
        {products.map((p) => (
          <li
            key={p.id}
            data-testid="admin-product-images-row"
            className="py-3 flex flex-wrap items-center gap-3"
          >
            <AdminProductSummary product={p} />
            <AdminProductImageButton
              productId={p.id}
              name={p.name}
              imageUrl={p.image_url ?? null}
              onUploaded={(url) => update(p.id, { image_url: url })}
            />
            <AdminProductLiveControls
              producerId={producerId}
              product={p}
              canHide
              onPatch={(patch) => update(p.id, patch)}
            />
            <AdminProductSizesButton product={p} onSaved={(_, saved) => update(p.id, saved)} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
