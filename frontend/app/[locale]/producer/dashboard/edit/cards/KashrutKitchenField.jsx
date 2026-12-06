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
import { Warning } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import InlineMessage from "@/components/ui/InlineMessage";

// Same three values the API accepts (schemas/producer.py ProducerUpdate) and
// the filter sends (filter-taxonomy.js kashrut_* apiParam).
const KITCHEN_VALUES = ["dairy", "meat", "parve"];

export default function KashrutKitchenField({ profile, onSave = () => {} }) {
  const t = useTranslations("dashboard.producer.kashrut");
  const tChrome = useTranslations("dashboard.producer.pricing");
  const tKitchen = useTranslations("kashrut.kitchen"); // same words as the page and the filter
  const [value, setValue] = useState(profile?.kashrut_dairy ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  // A select, not free text (MEH-1539 field standard): three values and «none».
  const change = async (next) => {
    const prev = value;
    setValue(next);
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      const payload = { kashrut_dairy: next || null };
      await api.put("/producers/me", payload);
      onSave(payload);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setValue(prev);
      setErrorMsg(detailToMessage(err?.response?.data?.detail) || tChrome("save_error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="kashrut-kitchen" className="space-y-1.5">
      <label htmlFor="kashrut-kitchen-select" className="text-sm font-medium block">
        {t("kitchen_label")}
      </label>
      {/* MEH-1539: the "where it appears" line. */}
      <p id="kashrut-kitchen-helper" className="text-xs text-fg-muted">
        {t("kitchen_helper")}
      </p>
      <select
        id="kashrut-kitchen-select"
        data-testid="kashrut-kitchen-select"
        aria-describedby="kashrut-kitchen-helper"
        value={value}
        disabled={saving}
        onChange={(e) => change(e.target.value)}
        className="w-full border border-primary/30 bg-primary/5 rounded-sm px-3 py-2 text-sm focus-ring"
      >
        <option value="">{t("kitchen_placeholder")}</option>
        {KITCHEN_VALUES.map((v) => (
          <option key={v} value={v}>
            {tKitchen(v)}
          </option>
        ))}
      </select>
      <p aria-live="polite" className="text-xs text-primary min-h-[1rem]">
        {saved ? tChrome("saved") : ""}
      </p>
      {errorMsg && (
        <InlineMessage size="xs" className="flex items-center gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {errorMsg}
        </InlineMessage>
      )}
    </div>
  );
}
