// @ts-check
"use client";

/**
 * Module:   SignupCountField
 * Purpose:  One number the owner types: how many people signed up off the
 *           site. Saved on blur / Enter, held to `max`, put back when the
 *           save fails, with «נשמר» once it is stored and «מלא» when no
 *           place is left.
 * Does NOT: call the API or say what the number is for. `onSave(n)` saves,
 *           updates `value`, and shows its own error before it rejects.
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
 *   label: import("react").ReactNode,
 *   value: number,
 *   max: number,
 *   cap?: number,
 *   onSave: (n: number) => Promise<unknown>,
 *   describedBy?: string,
 *   className?: string,
 *   labelClassName?: string,
 *   "data-testid"?: string,
 * }} props `value` is the stored number, `max` the ceiling, `cap` all the places (left out when there is no limit)
 */
export default function SignupCountField(props) {
  const { id, label, value: stored, max, cap, onSave, describedBy, className = "", labelClassName = "" } = props;
  const t = useTranslations("dashboard.producer.manage_experiences");
  const tSaved = useTranslations("dashboard.producer.pricing");
  // What she is typing. null = nothing: the field shows the stored number, also
  // when a refresh changes it, so leaving the field never sends an old one.
  const [draft, setDraft] = useState(/** @type {string | null} */ (null));
  const value = draft ?? String(stored);
  const [state, setState] = useState("idle"); // idle | saving | saved

  const save = async () => {
    if (state === "saving") return;
    const n = Number(value);
    // Focus + leave without typing is not an edit — never let the clamp below
    // lower a stored tally that is above today's ceiling.
    if (value === String(stored)) return setDraft(null);
    const clamped = Math.min(n, max);
    if (value.trim() === "" || !Number.isInteger(n) || n < 0 || clamped === stored) {
      setDraft(null);
      return;
    }
    setState("saving");
    try {
      await onSave(clamped);
      setState("saved");
    } catch {
      setState("idle");
    }
    setDraft(null);
  };

  return (
    <div className={`flex items-center gap-2 sm:gap-3 ${className}`} data-testid={props["data-testid"]}>
      <label htmlFor={id} className={`text-sm text-text ${labelClassName}`}>
        {label}
      </label>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
        <Input inline size="md"
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          value={value}
          aria-describedby={describedBy}
          // Not disabled while saving: the focus would fall off the page, and a question the save asks has to give it back here.
          onChange={(/** @type {any} */ e) => {
            if (state === "saving") return;
            setDraft(e.target.value);
            setState("idle");
          }}
          onBlur={save}
          onKeyDown={(/** @type {any} */ e) => {
            if (e.key !== "Enter") return;
            // Else the same press lands on a confirm dialog the save opens.
            e.preventDefault();
            e.currentTarget.blur();
          }}
          className="w-16 sm:w-20 text-center numeric"
        />
        {/* As tall as the field with both lines, so a save never moves it. */}
        <div className="w-14 shrink-0 text-sm leading-5">
          {cap !== undefined && (
            <p className="text-fg-muted numeric whitespace-nowrap" aria-hidden="true">{t("count_of", { cap })}</p>
          )}
          <p className="whitespace-nowrap" role="status">
            {state === "saved" ? (
              <span className="inline-flex items-center gap-1 font-medium text-primary">
                <Check size={14} weight="bold" aria-hidden="true" />
                {tSaved("saved")}
              </span>
            ) : (
              stored >= max && <span className="font-medium text-text">{t("count_full")}</span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
