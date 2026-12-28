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
import Select from "@/components/ui/Select";

// Same three values the API accepts (schemas/producer.py ProducerUpdate) and
// the filter sends (filter-taxonomy.js kashrut_* apiParam).
const KITCHEN_VALUES = ["dairy", "meat", "parve"];

export default function KashrutKitchenField({ profile, onSave = () => {} }) {
  const t = useTranslations("dashboard.producer.kashrut");
  const tChrome = useTranslations("dashboard.producer.pricing");
  const tKitchen = useTranslations("kashrut.kitchen"); // same words as the page and the filter
  const [value, setValue] = useState(profile?.kashrut_dairy ?? "");
  const { saving, saved, errorMsg, save } = useInstantProfileSave(onSave, tChrome("save_error"));

  // A select, not free text (MEH-1539 field standard): three values and «none».
  const change = (next) => {
    if (saving) return; // re-entry while a save runs; the select keeps focus
    const prev = value;
    setValue(next);
    save({ kashrut_dairy: next || null }, () => setValue(prev));
  };

  return (
    <div data-testid="kashrut-kitchen" className="space-y-1.5">
      {/* MEH-1539: the label, and the "where it appears" line as helper text. */}
      <Select
        id="kashrut-kitchen-select"
        data-testid="kashrut-kitchen-select"
        label={t("kitchen_label")}
        helperText={t("kitchen_helper")}
        value={value}
        aria-busy={saving}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">{t("kitchen_placeholder")}</option>
        {KITCHEN_VALUES.map((v) => (
          <option key={v} value={v}>
            {tKitchen(v)}
          </option>
        ))}
      </Select>
      <InstantSaveStatus saved={saved} savedText={tChrome("saved")} errorMsg={errorMsg} />
    </div>
  );
}
