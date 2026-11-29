// @ts-check
"use client";

/**
 * Module:   HoursChoice
 * Purpose:  An hours dropdown with «אחר…»: the owner picks a common value, or
 *           types any whole number of hours up to the server's cap.
 * Does NOT: save anything — the caller owns the value (OrderSettingsCard).
 *           Beyond a week needs a schema change (MEH-4012).
 * Related:  backend/app/models/product_orders.py:78,84 (both caps are 168).
 * History:  MEH-4021 (creation: «אחר» for the lead time and the cancel cutoff).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";

export const MAX_HOURS = 168;
const OTHER = "other";

/** What she typed → a whole number of hours in 0…MAX_HOURS. */
export function hoursFromInput(typed) {
  const n = Math.round(Number(typed));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_HOURS);
}

/**
 * @param {{ id: string, value: number, choices: number[], optionLabel: (hours: number) => string,
 *   onChange: (hours: number) => void, testId?: string }} props
 */
export default function HoursChoice({ id, value, choices, optionLabel, onChange, testId }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  // MEH-4021: a stored value off the list opens in «אחר», showing the number.
  const [other, setOther] = useState(() => !choices.includes(value));
  const pick = (/** @type {string} */ picked) => {
    if (picked === OTHER) return setOther(true);
    setOther(false);
    onChange(Number(picked));
  };
  return (
    <div className="space-y-2">
      <Select id={id} value={other ? OTHER : String(value)} onChange={(e) => pick(e.target.value)} data-testid={testId}>
        {choices.map((hours) => (
          <option key={hours} value={hours}>{optionLabel(hours)}</option>
        ))}
        <option value={OTHER}>{t("other_option")}</option>
      </Select>
      {other && (
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_HOURS}
          step={1}
          size="sm"
          label={t("other_hours_label", { max: MAX_HOURS })}
          value={String(value)}
          onChange={(e) => onChange(hoursFromInput(e.target.value))}
          data-testid={testId ? `${testId}-other` : undefined}
        />
      )}
    </div>
  );
}
