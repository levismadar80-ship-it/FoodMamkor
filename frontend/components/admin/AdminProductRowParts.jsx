// @ts-check
"use client";

/**
 * Module:   AdminProductRowParts
 * Purpose:  The two parts every product row of the admin edit page shares:
 *           the summary (name, price, «מוסתר מהעמוד») and the «מבית» picker
 *           with «מחיר» and «הסתרה מהעמוד» / «החזרה לעמוד».
 * Does NOT: add, rename, delete or upload (each panel keeps its own controls).
 * Related:  DraftProductsPanel.jsx (ownerless pages), AdminProductImagesPanel.jsx
 *           (owned, pending, rejected pages).
 * History:  MEH-3926 / MEH-3943 (creation).
 */

import { useTranslations } from "next-intl";
import ProductPrice from "@/components/ProductPrice";
import AdminProductSourcePicker from "@/components/admin/AdminProductSourcePicker"; // MEH-3977
import AdminProductPriceButton from "@/components/admin/AdminProductPriceButton"; // MEH-3943
import AdminProductHideButton from "@/components/admin/AdminProductHideButton"; // MEH-3926

/**
 * @typedef {{ id: string, name: string, price_min?: string | number | null,
 *   price_max?: string | number | null, price_unit?: string,
 *   hidden_by_admin_at?: string | null,
 *   source_producer?: { name: string, slug: string } | null }} AdminRowProduct
 */

/** @param {{ product: AdminRowProduct }} props */
export function AdminProductSummary({ product }) {
  const t = useTranslations("admin.producers.draft_products");
  // Below sm the name takes its own line instead of being truncated (MEH-3456).
  return (
    <span className="flex-1 min-w-0 basis-full sm:basis-auto">
      <span className="font-medium block truncate own-direction">{product.name}</span>
      <span className="text-sm text-muted">
        <ProductPrice product={product} />
      </span>
      {product.hidden_by_admin_at && (
        <span className="text-xs font-medium text-error block" data-testid="admin-product-hidden-badge">
          {t("hidden_badge")}
        </span>
      )}
    </span>
  );
}

/**
 * @param {{ producerId: string, product: AdminRowProduct, canHide: boolean,
 *   onPatch: (patch: object) => void }} props
 */
export function AdminProductLiveControls({ producerId, product, canHide, onPatch }) {
  return (
    <>
      <AdminProductSourcePicker
        producerId={producerId}
        productId={product.id}
        initialSource={product.source_producer ?? null}
      />
      <AdminProductPriceButton producerId={producerId} product={product} onSaved={onPatch} />
      {canHide && (
        <AdminProductHideButton
          producerId={producerId}
          productId={product.id}
          name={product.name}
          hiddenAt={product.hidden_by_admin_at ?? null}
          onChange={(at) => onPatch({ hidden_by_admin_at: at })}
        />
      )}
    </>
  );
}
