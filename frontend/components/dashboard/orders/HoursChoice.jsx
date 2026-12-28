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
import SHARED from "@/lib/server-constants.json";

// One control serves both the cancel cutoff and the lead time, so the lower cap.
const MAX_HOURS = Math.min(SHARED.order_max_cutoff_hours, SHARED.order_max_lead_hours);
const OTHER = "other";
const WHOLE = /^\d+$/;

/** What she typed → a whole number of hours in 0…MAX_HOURS, or null while it is not one. */
function hoursFromInput(typed) {
  const raw = String(typed).trim();
  if (!WHOLE.test(raw)) return null;
  return Math.min(Number(raw), MAX_HOURS);
}

/**
 * @param {{ id: string, value: number, choices: number[], optionLabel: (hours: number) => string,
 *   onChange: (hours: number) => void, testId?: string }} props
 */
export default function HoursChoice({ id, value, choices, optionLabel, onChange, testId }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  // MEH-4021: «אחר» is open when she picked it, or whenever the value is off the
  // list — derived, so a value set after mount (the setup draft) still shows.
  const [picked, setPicked] = useState(false);
  const other = picked || !choices.includes(value);
  // What is in the field, kept apart from the value: an empty or half-typed
  // field is not saved as 0 (0 = «בלי מינימום» / «בכל זמן»).
  // A new value from outside (the setup draft) replaces the field, during
  // render (React's "adjust state on a prop change"), not in an effect.
  const [typed, setTyped] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (hoursFromInput(typed) !== value) setTyped(String(value));
  }
  const pick = (/** @type {string} */ choice) => {
    setPicked(choice === OTHER);
    if (choice !== OTHER) onChange(Number(choice));
  };
  const type = (/** @type {string} */ raw) => {
    setTyped(raw);
    const hours = hoursFromInput(raw);
    if (hours !== null) onChange(hours);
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
          value={typed}
          onChange={(e) => type(e.target.value)}
          onBlur={() => setTyped(String(value))}
          data-testid={testId ? `${testId}-other` : undefined}
        />
      )}
    </div>
  );
}
