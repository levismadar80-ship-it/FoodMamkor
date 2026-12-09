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
 *           dashboard; hiding is the admin's reversible way out).
 * History:  MEH-3456 (creation). MEH-3977: «מבית» picker per row
 *           (AdminProductSourcePicker).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import AdminProductImageButton from "@/components/admin/AdminProductImageButton";
import AdminProductSourcePicker from "@/components/admin/AdminProductSourcePicker"; // MEH-3977
import AdminProductPriceButton from "@/components/admin/AdminProductPriceButton"; // MEH-3943
import AdminProductHideButton from "@/components/admin/AdminProductHideButton"; // MEH-3926
import ProductPrice from "@/components/ProductPrice";

/**
 * @param {{ producerId: string, initialProducts?: Array<{ id: string, name: string, image_url?: string | null,
 *   source_producer?: { name: string, slug: string } | null, price_min?: string | number | null,
 *   price_max?: string | number | null, price_unit?: string,
 *   hidden_by_admin_at?: string | null }> }} props
 */
export default function AdminProductImagesPanel({ producerId, initialProducts = [] }) {
  const tProducts = useTranslations("settings.products");
  const [products, setProducts] = useState(initialProducts);

  // 0 products → no panel (see header). 1 or many → one row each.
  if (products.length === 0) return null;

  /** @param {string} id @param {object} patch */
  const update = (id, patch) =>
    setProducts((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const t = useTranslations("admin.producers.draft_products");

  return (
    <section
      data-testid="admin-product-images-panel"
      className="bg-surface rounded-md border border-border p-6 mb-6 max-w-4xl"
    >
      <h2 className="font-semibold text-lg mb-2 text-primary">{tProducts("section_heading")}</h2>
      <ul className="divide-y divide-border">
        {products.map((p) => (
          <li
            key={p.id}
            data-testid="admin-product-images-row"
            className="py-3 flex flex-wrap items-center gap-3"
          >
            <span className="flex-1 min-w-0 basis-full sm:basis-auto">
              <span className="font-medium block truncate">{p.name}</span>
              <span className="text-sm text-muted">
                <ProductPrice product={p} />
              </span>
              {p.hidden_by_admin_at && (
                <span className="text-xs font-medium text-error block" data-testid="admin-product-hidden-badge">
                  {t("hidden_badge")}
                </span>
              )}
            </span>
            <AdminProductImageButton
              productId={p.id}
              name={p.name}
              imageUrl={p.image_url ?? null}
              onUploaded={(url) => update(p.id, { image_url: url })}
            />
            <AdminProductSourcePicker
              producerId={producerId}
              productId={p.id}
              initialSource={p.source_producer ?? null}
            />
            <AdminProductPriceButton producerId={producerId} product={p} onSaved={(patch) => update(p.id, patch)} />
            <AdminProductHideButton
              producerId={producerId}
              productId={p.id}
              name={p.name}
              hiddenAt={p.hidden_by_admin_at ?? null}
              onChange={(at) => update(p.id, { hidden_by_admin_at: at })}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
