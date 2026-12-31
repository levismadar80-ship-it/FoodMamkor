// @ts-check
"use client";

/**
 * Module:   MenuImportResult
 * Purpose:  What the publish did (MEH-4590): products added, updated and left
 *           out, and the way on to the delivery settings when the catalog
 *           listed delivery rows.
 * Does NOT: save the delivery rows: the host hands them to the delivery card,
 *           where the owner checks and saves.
 * Related:  components/MenuImport.jsx · edit/cards/DeliveryFromCatalog.jsx.
 * History:  MEH-4590 (creation).
 */

import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @typedef {{ created: number, updated: number, skipped: number,
 *   delivery: import("@/lib/menu-delivery").DeliveryRow[] }} ImportDone
 */

/** @param {{ done: ImportDone, onOpenDelivery?: (() => void) | null }} props */
export default function MenuImportResult({ done, onOpenDelivery = null }) {
  const t = useTranslations("settings.products.menu_import");
  const lines = [
    done.created > 0 && t("done_created", { count: done.created }),
    done.updated > 0 && t("done_updated", { count: done.updated }),
    done.skipped > 0 && t("already", { count: done.skipped }),
  ].filter(Boolean);
  return (
    <section data-testid="menu-done" role="status" className="mb-4 space-y-2 rounded-lg border border-primary/30 p-4">
      <p className="text-sm font-semibold text-text">{lines.length ? lines.join(" ") : t("done_none")}</p>
      {done.delivery.length > 0 && (
        <>
          <p className="text-sm text-fg-muted">{uiNames(t(onOpenDelivery ? "delivery_ready" : "delivery_where"))}</p>
          {onOpenDelivery && (
            <Button type="button" variant="outlined" size="sm" onClick={onOpenDelivery}>{t("delivery_cta")}</Button>
          )}
        </>
      )}
    </section>
  );
}
