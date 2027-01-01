"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/KashrutKitchenField
 * Purpose:  The owner's «המטבח שלכם» choice (dairy / meat / parve), saved on change.
 * Does NOT: make a business kosher: the value is shown and filtered on only
 *           beside a verified, unexpired kashrut badge (backend
 *           ProducerListOut._gate_kashrut_dairy, services/kashrut_filters.py).
 * Related:  KashrutCard.jsx (mounts it), ../ReservistOwnedCard.jsx (the same
 *           save-on-change shape), docs/audits/dashboard-field-guidance-audit.md.
 * History:  MEH-4379 (MEH-4367 chunk B).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useInstantProfileSave } from "@/lib/use-instant-profile-save";
import InstantSaveStatus from "@/components/ui/InstantSaveStatus";
import PillChoice from "@/components/ui/PillChoice";

// Same three values the API accepts (schemas/producer.py ProducerUpdate) and
// the filter sends (filter-taxonomy.js kashrut_* apiParam).
const KITCHEN_VALUES = ["dairy", "meat", "parve"];

export default function KashrutKitchenField({ profile, onSave = () => {} }) {
  const t = useTranslations("dashboard.producer.kashrut");
  const tChrome = useTranslations("dashboard.producer.pricing");
  const tKitchen = useTranslations("kashrut.kitchen"); // same words as the page and the filter
  const [value, setValue] = useState(profile?.kashrut_dairy ?? "");
  const { saving, saved, errorMsg, save } = useInstantProfileSave(onSave, tChrome("save_error"));

  // Buttons, not free text (MEH-1539 field standard): three values and «none».
  const change = (next) => {
    if (saving) return; // re-entry while a save runs; the buttons keep focus
    const prev = value;
    setValue(next);
    save({ kashrut_dairy: next || null }, () => setValue(prev));
  };

  return (
    <div data-testid="kashrut-kitchen" className="space-y-1.5">
      {/* MEH-1539: the label, and the "where it appears" line as helper text. */}
      <PillChoice
        testId="kashrut-kitchen-choice"
        label={t("kitchen_label")}
        value={value}
        options={[{ value: "", label: t("kitchen_placeholder") }, ...KITCHEN_VALUES.map((v) => ({ value: v, label: tKitchen(v) }))]}
        onChange={change}
      />
      <p className="text-xs text-fg-muted">{t("kitchen_helper")}</p>
      <InstantSaveStatus saved={saved} savedText={tChrome("saved")} errorMsg={errorMsg} />
    </div>
  );
}
