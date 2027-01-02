// @ts-check
"use client";
/**
 * Module:   DeliveryFromCatalog
 * Purpose:  The delivery and pickup rows read from the owner's own catalog
 *           screenshots (MEH-4590), shown on the delivery card: which adds an
 *           area with its fee, which is there already, which names no town we
 *           know. One button lays the new ones over the card's form.
 * Does NOT: save (DeliveryCard's «שמירה»), take a town out of a zone she
 *           already has, or tick pickup for her.
 * Related:  lib/menu-delivery.js (the plan) · DeliveryFill.jsx
 *           (deliveryDraftPatch, the same merge) · components/MenuImport.jsx.
 * History:  MEH-4590 (creation).
 */
import { AddButton } from "@/components/ui/ActionButton";
import Box from "@/components/ui/Box";
import { useState } from "react";
import { useTranslations } from "next-intl";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { catalogDraft, planDelivery } from "@/lib/menu-delivery";
import { formatPrice } from "@/lib/utils";
import { deliveryDraftPatch } from "@/components/dashboard/edit/cards/DeliveryFill";
import { suggestZoneName } from "@/components/dashboard/edit/cards/DeliveryZonesEditor";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @param {{ rows: import("@/lib/menu-delivery").DeliveryRow[], form: any,
 *   set: (patch: Record<string, unknown>) => void }} props `form` / `set`: DeliveryCard's own
 */
export default function DeliveryFromCatalog({ rows, form, set }) {
  const t = useTranslations("dashboard.producer.delivery");
  const tCommon = useTranslations("common");
  const [state, setState] = useState(/** @type {"open" | "added" | "closed"} */ ("open"));
  if (state === "closed") return null;
  if (state === "added") {
    return <InlineMessage tone="success" size="sm" className="mb-4" data-testid="delivery-catalog-added">{t("catalog_added")}</InlineMessage>;
  }
  const plan = planDelivery(rows, form.zones);
  const canAdd = plan.some((r) => r.state === "new");
  /** @param {string[]} cities */
  const suggest = (cities) => suggestZoneName(cities, (key, v) => t(`zone_name_suggest_${key}`, v));
  return (
    <Box as="section" tone="tint" data-testid="delivery-catalog" className="mb-4 space-y-2 p-3">
      <p className="text-sm font-semibold text-text">{t("catalog_title")}</p>
      {canAdd && <p className="text-xs text-fg-muted">{uiNames(t("catalog_intro"))}</p>}
      <ul className="space-y-1 text-sm">
        {plan.map((r) => (
          <li key={r.name} data-state={r.state}>
            {r.name}{r.fee != null && ` · ${formatPrice(r.fee)}`}
            {r.state !== "new" && <span className="block text-xs text-fg-muted">{uiNames(t(`catalog_${r.state}`))}</span>}
          </li>
        ))}
      </ul>
      {canAdd && (
        <AddButton onClick={() => {
          set(deliveryDraftPatch(catalogDraft(plan), form, suggest));
          setState("added");
        }}>
          {t("catalog_add")}
        </AddButton>
      )}
      <ActionRow>
        <Button type="button" variant="outlined" size="sm" onClick={() => setState("closed")}>{tCommon("date_field.cancel")}</Button>
      </ActionRow>
    </Box>
  );
}
