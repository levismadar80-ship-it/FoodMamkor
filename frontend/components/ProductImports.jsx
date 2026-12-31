// @ts-check
"use client";

/**
 * Module:   ProductImports
 * Purpose:  the ways to bring in many products at once, over the products
 *           list: «העלאת תפריט» (MenuImport) and «ייבוא מגיליון» (CatalogSync),
 *           and the button that opens them past the first products (MEH-4821).
 * Does NOT: read a menu or a sheet, or decide when to fold (ProductsSection).
 * Related:  ./ProductsSection.jsx, ./MenuImport.jsx, ./CatalogSync.jsx.
 * History:  MEH-3430, MEH-4425, MEH-4821 (inside ProductsSection); MEH-4467
 *           (a file of its own).
 */

import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";

import CatalogSync from "@/components/CatalogSync";
import MenuImport from "@/components/MenuImport";
import Button from "@/components/ui/Button";
import { clearPendingImport } from "@/lib/signup-import";

/** MEH-4821: the four ways to import wait behind one button (Sapir 26/12/2026). @param {{ open: boolean, onToggle: () => void }} props */
export function ImportToggle({ open, onToggle }) {
  const t = useTranslations("settings.products");
  return (
    <Button type="button" variant="outlined" size="sm" data-testid="products-import-toggle"
      aria-expanded={open} aria-controls="products-import"
      onClick={onToggle}
    >
      {t("import_cta")}
      <CaretDown size={14} weight="bold" aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`} />
    </Button>
  );
}

/** @param {any} props `signup`: the rows a new owner imported at signup (MEH-297), what they came from, and whether there were any on the way in. */
export default function ProductImports({ products, loadError, hidden, folded, signup, beforeWrite, onChanged, onDelivery, onOpenDelivery }) {
  const shown = products && !loadError;
  return (
    <div id="products-import">
      {/* MEH-3430: «העלאת תפריט» — a strip at 0–2 products, a button at 3+.
          Steps aside while a product form is open; a review in progress stays. */}
      {shown && (
        <MenuImport
          // MEH-297: rows imported at signup open straight in review; the key
          // remounts it when they appear after the first render.
          // MEH-3457: only on the way in. Publishing clears the rows, and a
          // remount then would wipe the summary and the delivery offer.
          key={signup.cameFrom ? "signup" : "own"}
          productCount={products.length}
          hidden={hidden}
          folded={folded}
          initialRows={signup.rows}
          initialSource={signup.from?.source ?? null}
          initialReadInfo={signup.from?.readInfo ?? null}
          onClosed={signup.rows ? clearPendingImport : undefined}
          beforeWrite={beforeWrite}
          onPublished={onChanged}
          onDelivery={onDelivery}
          onOpenDelivery={onOpenDelivery}
        />
      )}

      {/* MEH-4425: «ייבוא מגיליון» — a secondary import action on the product
          list (Shopify / Wix / Square place import there). Same step-aside rule. */}
      {shown && (
        <CatalogSync
          hidden={hidden}
          folded={folded}
          beforeWrite={beforeWrite}
          onSynced={onChanged}
        />
      )}
    </div>
  );
}
