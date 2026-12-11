// @ts-check
"use client";

/**
 * Module:   AdminProductImagesPanel
 * Purpose:  On the admin edit page of a page whose products the admin may not
 *           edit (a page with an owner, or a pending / rejected one), list
 *           its products with the photo button, so the admin can add the
 *           photos the owner sent (Sandra, 19.11).
 * Touches:  POST /upload/product-image/{product_id}, via AdminProductImageButton.
 * Does NOT: render for a draft or an ownerless live / hidden page (DraftProductsPanel
 *           carries the same button there, MEH-4286), render with 0 products (nothing to put a photo on — the
 *           catalog import above is where products come from), or add, edit
 *           or delete a product (that is the owner's dashboard). Its sizes,
 *           though, the admin may fix (MEH-4554, AdminProductSizesButton).
 * History:  MEH-3456 (creation). MEH-3977: «מבית» picker per row
 *           (AdminProductSourcePicker). MEH-4554: sizes per row.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import AdminProductImageButton from "@/components/admin/AdminProductImageButton";
import AdminProductSourcePicker from "@/components/admin/AdminProductSourcePicker"; // MEH-3977
import AdminProductSizesButton from "@/components/admin/AdminProductSizesButton"; // MEH-4554

/**
 * @param {{ producerId: string, initialProducts?: Array<{ id: string, name: string, image_url?: string | null,
 *   source_producer?: { name: string, slug: string } | null,
 *   variants?: { id: string, name: string, price_agorot?: number | null, in_stock: boolean }[] }> }} props
 */
export default function AdminProductImagesPanel({ producerId, initialProducts = [] }) {
  const tProducts = useTranslations("settings.products");
  const [products, setProducts] = useState(initialProducts);

  // 0 products → no panel (see header). 1 or many → one row each.
  if (products.length === 0) return null;

  /** @param {string} id @param {string} url */
  const setImage = (id, url) =>
    setProducts((list) => list.map((p) => (p.id === id ? { ...p, image_url: url } : p)));

  return (
    <section
      data-testid="admin-product-images-panel"
      className="bg-surface rounded-md border border-border p-4 md:p-6 mb-6 max-w-4xl"
    >
      <h2 className="font-semibold text-lg mb-2 text-primary">{tProducts("section_heading")}</h2>
      <ul className="divide-y divide-border">
        {products.map((p) => (
          <li
            key={p.id}
            data-testid="admin-product-images-row"
            className="py-3 flex flex-wrap items-center gap-3"
          >
            <span className="flex-1 min-w-0 font-medium truncate">{p.name}</span>
            <AdminProductImageButton
              productId={p.id}
              name={p.name}
              imageUrl={p.image_url ?? null}
              onUploaded={(url) => setImage(p.id, url)}
            />
            <AdminProductSourcePicker
              producerId={producerId}
              productId={p.id}
              initialSource={p.source_producer ?? null}
            />
            <AdminProductSizesButton
              productId={p.id}
              name={p.name}
              variants={p.variants || []}
              onSaved={(variants) =>
                setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, variants } : x)))
              }
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
