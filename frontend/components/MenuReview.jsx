// @ts-check
"use client";

/**
 * Module:   MenuReview
 * Purpose:  The check before a menu is published (MEH-3430, split out of
 *           MenuImport by MEH-4590): what the read found and what it left
 *           out, one editable row per product, and the publish button that
 *           says how many are added and how many updated.
 * Does NOT: call the API or hold the rows (components/MenuImport.jsx does).
 * Related:  components/MenuReviewRow.jsx · components/MenuDeliveryRows.jsx.
 * History:  MEH-4590 (creation).
 */

import { useTranslations } from "next-intl";
import ActionRow from "@/components/ui/ActionRow";
import Box from "@/components/ui/Box";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import MenuReviewRow, { rowProblem } from "@/components/MenuReviewRow";
import MenuDeliveryRows from "@/components/MenuDeliveryRows";
import { ScreenshotNotes } from "@/components/MenuImportScreenshots";
import SHARED from "@/lib/server-constants.json";

const MAX_PRODUCTS = SHARED.max_products;

/** @typedef {import("./MenuReviewRow").MenuDraftRow} Row */
/**
 * @typedef {{ source: "menu" | "wolt" | "whatsapp", merged: number, failed: boolean, capped: boolean,
 *   rowsCapped: boolean, sheetUrl: string | null,
 *   delivery: import("@/lib/menu-delivery").DeliveryRow[] }} ReadInfo
 */

/** @param {Row[]} rows @param {string} action */
const count = (rows, action) => rows.filter((r) => (r.action ?? "add") === action).length;

/** @param {{ rows: Row[], read: ReadInfo, overCap: boolean }} props */
function ReviewNotes({ rows, read, overCap }) {
  const t = useTranslations("settings.products.menu_import");
  const skipped = count(rows, "skip");
  return (
    <>
      <p className="text-sm font-semibold text-text" role="status">{t("found", { count: rows.length })}</p>
      {skipped > 0 && <InlineMessage tone="info" size="xs" data-testid="menu-already">{t("already", { count: skipped })}</InlineMessage>}
      {/* MEH-3478: a heading on the menu becomes a product group on publish. */}
      {rows.some((r) => (r.action ?? "add") === "add" && r.section?.trim()) && (
        <p className="text-xs text-fg-muted" data-testid="menu-sections-hint">{t("sections_hint")}</p>
      )}
      {read.merged > 0 && (
        <p className="text-xs text-fg-muted" data-testid="menu-merged">{t("merged", { count: read.merged })}</p>
      )}
      {read.failed && <InlineMessage tone="info" size="xs" data-testid="menu-partial">{t("partial")}</InlineMessage>}
      {read.capped && <InlineMessage tone="info" size="xs" data-testid="menu-capped">{t("capped")}</InlineMessage>}
      {read.rowsCapped && <InlineMessage tone="info" size="xs" data-testid="menu-rows-capped">{t("rows_capped")}</InlineMessage>}
      {read.source !== "menu" && <ScreenshotNotes source={read.source} />}
      {overCap && <InlineMessage tone="info" size="xs" data-testid="menu-cap">{t("cap")}</InlineMessage>}
      <MenuDeliveryRows rows={read.delivery} />
    </>
  );
}

/**
 * «פרסום 3 מוצרים», «עדכון מוצר אחד», or both in one line.
 * @param {(key: string, v: { count: number }) => string} t @param {number} added @param {number} updated
 */
function publishLabel(t, added, updated) {
  if (updated === 0) return t("publish", { count: added });
  return t(added === 0 ? "publish_updates" : "publish_both", { count: added + updated });
}

/**
 * @param {{ rows: Row[], read: ReadInfo, productCount: number, publishing: boolean, error: string,
 *   onRow: (key: string, patch: Partial<Row>) => void, onRemove: (key: string) => void,
 *   onPublish: () => void, onClose: () => void }} props
 */
export default function MenuReview({ rows, read, productCount, publishing, error, onRow, onRemove, onPublish, onClose }) {
  const t = useTranslations("settings.products.menu_import");
  const tp = useTranslations("settings.products");
  const tCommon = useTranslations("common");
  const added = count(rows, "add");
  const updated = count(rows, "update");
  const overCap = productCount + added > MAX_PRODUCTS;
  const waiting = rows.some((r) => rowProblem(r) !== null || r.uploading);
  // Every row is on the page already: there is nothing to publish, only to close.
  const nothing = rows.length > 0 && added + updated === 0;
  return (
    <Box as="section" tone="tint" corner="card" data-testid="menu-review" className="p-4 mb-4 space-y-3">
      <ReviewNotes rows={rows} read={read} overCap={overCap} />
      <ul className="space-y-3">
        {rows.map((r) => <MenuReviewRow key={r.key} row={r} onChange={onRow} onRemove={onRemove} />)}
      </ul>
      {error && <InlineMessage size="sm">{error}</InlineMessage>}
      <ActionRow>
        {!nothing && (
          <Button type="button" onClick={onPublish} loading={publishing}
            disabled={rows.length === 0 || overCap || waiting || publishing}>
            {publishLabel(t, added, updated)}
          </Button>
        )}
        <Button type="button" variant="outlined" onClick={onClose}>
          {nothing ? tCommon("date_field.cancel") : tp("cancel_edit_cta")}
        </Button>
      </ActionRow>
    </Box>
  );
}
