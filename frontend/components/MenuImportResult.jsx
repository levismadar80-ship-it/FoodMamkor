// @ts-check
"use client";

/**
 * Module:   MenuImportResult
 * Purpose:  What the publish did (MEH-4590): products added, updated and left
 *           out, the way on to the delivery settings when the catalog
 *           listed delivery rows, and the offer to connect the Google sheet
 *           the products came from (MEH-4821).
 * Does NOT: save the delivery rows: the host hands them to the delivery card,
 *           where the owner checks and saves.
 * Related:  components/MenuImport.jsx · edit/cards/DeliveryFromCatalog.jsx.
 * History:  MEH-4590 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Box from "@/components/ui/Box";
import InlineMessage from "@/components/ui/InlineMessage";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @typedef {{ created: number, updated: number, skipped: number, sheetUrl?: string | null,
 *   delivery: import("@/lib/menu-delivery").DeliveryRow[] }} ImportDone
 */

/** @param {{ done: ImportDone, onOpenDelivery?: (() => void) | null, onConnectSheet?: ((url: string) => Promise<string>) | null }} props `onConnectSheet` answers with the error to show, or "". */
export default function MenuImportResult({ done, onOpenDelivery = null, onConnectSheet = null }) {
  const t = useTranslations("settings.products.menu_import");
  const tSync = useTranslations("settings.products.catalog_sync");
  const lines = [
    done.created > 0 && t("done_created", { count: done.created }),
    done.updated > 0 && t("done_updated", { count: done.updated }),
    done.skipped > 0 && t("already", { count: done.skipped }),
  ].filter(Boolean);
  const sheetUrl = done.sheetUrl;
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");
  const connect = async () => {
    if (!sheetUrl || !onConnectSheet) return;
    setConnecting(true);
    setError("");
    setError(await onConnectSheet(sheetUrl));
    setConnecting(false);
  };
  return (
    <Box as="section" tone="tint" corner="card" data-testid="menu-done" role="status" className="mb-4 space-y-2 p-4">
      <p className="text-sm font-semibold text-text">{lines.length ? lines.join(" ") : t("done_none")}</p>
      {done.delivery.length > 0 && (
        <>
          <p className="text-sm text-fg-muted">{uiNames(t(onOpenDelivery ? "delivery_ready" : "delivery_where"))}</p>
          {onOpenDelivery && (
            <Button type="button" variant="outlined" size="sm" onClick={onOpenDelivery}>{t("delivery_cta")}</Button>
          )}
        </>
      )}
      {sheetUrl && onConnectSheet && (
        <>
          <p className="text-sm text-fg-muted">{t("sheet_offer")}</p>
          <Button type="button" variant="outlined" size="sm" data-testid="menu-connect-sheet" loading={connecting} loadingText={tSync("connecting")} onClick={connect}>{tSync("submit_sheet")}</Button>
          <p className="text-xs text-fg-muted">{t("sheet_offer_note")}</p>
          {error && <InlineMessage size="sm">{error}</InlineMessage>}
        </>
      )}
    </Box>
  );
}
