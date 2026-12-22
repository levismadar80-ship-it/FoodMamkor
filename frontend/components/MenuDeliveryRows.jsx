// @ts-check
"use client";

/**
 * Module:   MenuDeliveryRows
 * Purpose:  The delivery and pickup rows a catalog listed among its products
 *           (MEH-4590), named on the review screen so the owner sees they
 *           were read and will not become products.
 * Does NOT: save them. After the publish MenuImportResult offers them to the
 *           delivery card (edit/cards/DeliveryFromCatalog.jsx).
 * History:  MEH-4590 (creation).
 */

import { useTranslations } from "next-intl";
import { formatPrice } from "@/lib/utils";

/** @param {{ rows: import("@/lib/menu-delivery").DeliveryRow[] }} props */
export default function MenuDeliveryRows({ rows }) {
  const t = useTranslations("settings.products.menu_import");
  if (rows.length === 0) return null;
  return (
    <div data-testid="menu-delivery" className="rounded-md bg-primary/5 p-3 text-xs text-fg-muted">
      <p>{t("delivery_rows", { count: rows.length })}</p>
      <ul className="mt-1 list-disc ps-4">
        {rows.map((r) => (
          <li key={r.name}>{r.name}{r.fee != null && ` · ${formatPrice(r.fee)}`}</li>
        ))}
      </ul>
    </div>
  );
}
