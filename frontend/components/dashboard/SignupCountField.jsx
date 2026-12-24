// @ts-check
"use client";

/**
 * Module:   SignupCountField
 * Purpose:  One number the owner types: how many people signed up off the
 *           site. Saved on blur / Enter, held to `max`, put back when the
 *           save fails, with a check mark once it is stored.
 * Does NOT: call the API or say what the number is for. `onSave(n)` saves and
 *           resolves to the stored number, and shows its own error before it
 *           rejects.
 * Related:  components/dashboard/WorkshopDateCounts.jsx (one per date) ·
 *           app/[locale]/producer/dashboard/experiences/page.js
 * History:  MEH-2663 / MEH-2766 (inside the experiences page); MEH-4799 (own
 *           file, for workshops with dates).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import Input from "@/components/ui/Input";

/**
 * @param {{
 *   id: string,
 *   label: string,
 *   value: number,
 *   max: number,
 *   cap?: number | null,
 *   onSave: (n: number) => Promise<number>,
 *   describedBy?: string,
 *   className?: string,
 *   labelClassName?: string,
 *   "data-testid"?: string,
 * }} props `value` is the stored number, `max` the ceiling, `cap` the number after the slash (left out: nothing after the field)
 */
export default function SignupCountField(props) {
  const { id, label, value: stored, max, cap, onSave, describedBy, className = "", labelClassName = "" } = props;
  const t = useTranslations("dashboard.producer.pricing");
  const [value, setValue] = useState(String(stored));
  const [state, setState] = useState("idle"); // idle | saving | saved

  const save = async () => {
    const n = Number(value);
    // Focus + leave without typing is not an edit — never let the clamp below
    // lower a stored tally that is above today's ceiling.
    if (value === String(stored)) return;
    const clamped = Math.min(n, max);
    if (value.trim() === "" || !Number.isInteger(n) || n < 0 || clamped === stored) {
      setValue(String(stored));
      return;
    }
    setState("saving");
    try {
      setValue(String(await onSave(clamped)));
      setState("saved");
    } catch {
      setValue(String(stored));
      setState("idle");
    }
  };

  return (
    <div className={`flex items-center gap-3 ${className}`} data-testid={props["data-testid"]}>
      <label htmlFor={id} className={`text-sm text-text ${labelClassName}`}>
        {label}
      </label>
      <div className="flex items-center gap-2 shrink-0">
        <Input inline size="md"
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          value={value}
          aria-describedby={describedBy}
          disabled={state === "saving"}
          onChange={(/** @type {any} */ e) => {
            setValue(e.target.value);
            setState("idle");
          }}
          onBlur={save}
          onKeyDown={(/** @type {any} */ e) => {
            if (e.key !== "Enter") return;
            // MEH-4802: a save may open a confirm dialog, which takes the focus;
            // without this the same Enter then presses its button.
            e.preventDefault();
            e.currentTarget.blur();
          }}
          className="w-20 text-center numeric"
        />
        {cap != null && <span className="text-sm text-fg-muted numeric" aria-hidden="true">/ {cap}</span>}
        {/* Its place is kept, so the check mark never moves the field. */}
        <span className="w-[18px] shrink-0" role="status">
          {state === "saved" && (
            <>
              <Check size={18} weight="bold" className="text-primary" aria-hidden="true" />
              <span className="sr-only">{t("saved")}</span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
