// @ts-check
"use client";
/**
 * Module:   SameNameDialog
 * Purpose:  A new product has the name of one that is already there: shows that
 *           product and offers to edit it, or to add another one all the same.
 * Does NOT: block a second product of the same name (two breads may both be
 *           «לחם», MEH-2137), or drop what was typed: closing keeps the form.
 * Related:  components/ProductsSection.jsx (the host)
 * History:  MEH-2137 (a yes/no question) · MEH-4821 (shows the product and
 *           opens it; Sapir approved it 01/01/2027)
 */
import Image from "next/image";
import { useTranslations } from "next-intl";
import ProductPrice from "@/components/ProductPrice";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import { optimizeCloudinary } from "@/lib/cloudinary";

const THUMB = 56;

/** @param {{ product: any, saving: boolean, onEdit: () => void, onAdd: () => void, onClose: () => void, fallbackFocus: () => HTMLElement | null }} props */
export default function SameNameDialog({ product, saving, onEdit, onAdd, onClose, fallbackFocus }) {
  const t = useTranslations("settings.products.duplicate_name_confirm");
  return (
    <Dialog onClose={onClose} labelledBy="product-duplicate-title" size="sm" className="space-y-3" fallbackFocus={fallbackFocus} dismissible={!saving}>
      <p id="product-duplicate-title" className="font-medium text-base text-text">{t("title", { name: product.name.trim() })}</p>
      <div className="flex items-center gap-3 rounded-md border border-border p-3" data-testid="duplicate-product">
        {product.image_url && (
          <Image src={optimizeCloudinary(product.image_url, { aspectRatio: "1:1", width: THUMB * 2 })} alt="" width={THUMB} height={THUMB} className="h-14 w-14 shrink-0 rounded-md object-cover" />
        )}
        <div className="min-w-0">
          <p className="font-medium text-text [overflow-wrap:anywhere]">{product.name}</p>
          <p className="text-sm text-fg-muted"><ProductPrice product={product} /></p>
        </div>
      </div>
      <p className="text-sm text-text">{t("body")}</p>
      <ActionRow>
        <Button type="button" data-testid="duplicate-edit" data-autofocus disabled={saving} onClick={onEdit} size="sm">{t("edit")}</Button>
        <Button type="button" data-testid="duplicate-confirm" busy={saving} onClick={onAdd} variant="outlined" size="sm">{t("confirm")}</Button>
      </ActionRow>
    </Dialog>
  );
}
