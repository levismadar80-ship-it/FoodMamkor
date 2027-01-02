// @ts-check
"use client";

/**
 * Module:   MenuRowMatch
 * Purpose:  A row the menu reader found that the page already has, or nearly
 *           has (MEH-4590): says which product, at what price, and lets the
 *           owner choose. The same name: leave it (the default) or update it.
 *           A close name: a new product (the default) or an update of it.
 * Does NOT: update anything itself (the publish route does, price first), or
 *           offer an update for a product sold in sizes or still a draft
 *           (`can_update`, backend/app/services/menu_match.py).
 * Related:  components/MenuReviewRow.jsx · components/MenuReview.jsx.
 * History:  MEH-4590 (creation).
 */

import { useTranslations } from "next-intl";
import PillChoice from "@/components/ui/PillChoice";
import Box from "@/components/ui/Box";
import { formatPriceRange } from "@/lib/utils";

/**
 * @typedef {{ id: string, name: string, price_min?: string | null, price_max?: string | null,
 *   same_name: boolean, can_update: boolean }} ExistingProduct
 * @typedef {"add" | "update" | "skip"} RowAction
 */

/**
 * What a row does unless the owner says otherwise: the same name is not added
 * twice (the publish route would skip it too), a close name is hers to judge.
 * @param {ExistingProduct | null | undefined} existing @returns {RowAction}
 */
export const defaultAction = (existing) => (existing?.same_name ? "skip" : "add");

/**
 * @param {{ rowKey: string, existing: ExistingProduct, action: RowAction, onAction: (a: RowAction) => void }} props
 */
export default function MenuRowMatch({ rowKey, existing, action, onAction }) {
  const t = useTranslations("settings.products.menu_import");
  const price = formatPriceRange(existing.price_min, existing.price_max);
  const same = existing.same_name;
  const said = same ? t("match_same") : t("match_similar", { name: existing.name });
  const other = same ? { value: "skip", label: t("match_skip") } : { value: "add", label: t("match_new") };
  return (
    <Box tone="tint" bare data-testid="menu-row-match" className="space-y-2 p-2">
      <p className="text-sm text-text">
        {said}
        {price && <span className="text-fg-muted"> {t("match_price", { price })}</span>}
      </p>
      {existing.can_update ? (
        <PillChoice label={said} hideLabel value={action} testId={`menu-match-${rowKey}`}
          options={[other, { value: "update", label: t("match_update") }]}
          onChange={(v) => onAction(/** @type {RowAction} */ (v))} />
      ) : (
        <p className="text-xs text-fg-muted">{t(same ? "match_locked" : "match_locked_similar")}</p>
      )}
      {action === "update" && <p className="text-xs text-fg-muted">{t("match_update_hint")}</p>}
    </Box>
  );
}
