// @ts-check
"use client";

/**
 * Module:   DateField
 * Purpose:  The one date field of the site: a button that reads like a field
 *           («יום ה׳, 17.12.2026») and opens a Hebrew month calendar
 *           (React DayPicker, MIT) in ui/Dialog. The value is the string a
 *           native <input type="date"> gives («YYYY-MM-DD»), so callers swap
 *           in without touching their state or their API payloads.
 * Why:      a native date field shows the phone's own format and picker
 *           (MM/DD/YYYY on an English phone, a different picker per browser),
 *           and nothing in HTML can make it Hebrew. Same reason as
 *           ui/TimeOfDaySelect (MEH-3955) for the time half.
 * Does NOT: know about time zones. The value is a wall-clock calendar date;
 *           it is turned into a Date at local noon and back, so a browser in
 *           any zone round-trips the same day.
 * Does NOT: let her type the date. The calendar grid is keyboard-reachable
 *           (arrows, PageUp/PageDown for months), and every day is read out
 *           in full Hebrew by a screen reader («יום חמישי, 17 בדצמבר 2026»).
 * Related:  ui/DateTimeField.jsx (date + time, built on this) ·
 *           eslint-rules/design-system.mjs `no-html-date` (raw date fields
 *           outside components/ui are counted and may only go down).
 * History:  15/12/2026 — date pickers unified site-wide (Sapir's root fix).
 *
 * @param {{
 *   label?: import("react").ReactNode,
 *   ariaLabel?: string,
 *   value: string,
 *   onChange: (value: string) => void,
 *   min?: string,
 *   max?: string,
 *   required?: boolean,
 *   clearable?: boolean,
 *   helperText?: import("react").ReactNode,
 *   describedBy?: string,
 *   invalid?: boolean,
 *   disabled?: boolean,
 *   size?: "md" | "sm" | "xs",
 *   block?: boolean,
 *   className?: string,
 *   id?: string,
 *   name?: string,
 *   testId?: string,
 * }} props
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { DayPicker } from "react-day-picker";
import { he } from "react-day-picker/locale";
import { CalendarBlank } from "@phosphor-icons/react";
import "react-day-picker/style.css";

import Button from "./Button";
import Dialog from "./Dialog";
import { FieldShell, fieldClasses } from "./field";
import { dateTimeFormat } from "@/lib/intl-cache";
import { MARKET } from "@/lib/site-region";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NOON = 12;

/** «YYYY-MM-DD» → a Date at local noon, or undefined. @param {string | undefined} s */
export function parseIsoDate(s) {
  const m = ISO_DATE.exec(s || "");
  if (!m) return undefined;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), NOON);
}

/** A Date → «YYYY-MM-DD» in local time. @param {Date} d */
export function toIsoDate(d) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// WAI-ARIA date picker dialog: focus opens on the chosen day, else today.
// ui/Dialog focuses the `data-autofocus` element after its children mount,
// so the day is marked instead of using DayPicker's own autoFocus.
/** @param {any} props */
function ChosenFirst({ day, modifiers, ...props }) {
  return <button {...props} data-autofocus={modifiers.selected || undefined} />;
}
/** @param {any} props */
function TodayFirst({ day, modifiers, ...props }) {
  return <button {...props} data-autofocus={modifiers.today || undefined} />;
}

const ACCENT = /** @type {import("react").CSSProperties} */ ({
  "--rdp-accent-color": "rgb(var(--color-primary))",
  "--rdp-accent-background-color": "rgb(var(--color-primary) / 0.12)",
  "--rdp-today-color": "rgb(var(--color-primary))",
});

const DISPLAY_OPTIONS = /** @type {const} */ ({ weekday: "short", day: "numeric", month: "numeric", year: "numeric" });

/** «יום ה׳, 17.12.2026». @param {Date} d */
export function formatHebrewDate(d) {
  return dateTimeFormat(MARKET.locale, DISPLAY_OPTIONS).format(d);
}

/**
 * @param {{
 *   label?: import("react").ReactNode,
 *   ariaLabel?: string,
 *   value: string,
 *   onChange: (value: string) => void,
 *   min?: string,
 *   max?: string,
 *   required?: boolean,
 *   clearable?: boolean,
 *   helperText?: import("react").ReactNode,
 *   describedBy?: string,
 *   invalid?: boolean,
 *   disabled?: boolean,
 *   size?: "md" | "sm" | "xs",
 *   block?: boolean,
 *   className?: string,
 *   id?: string,
 *   name?: string,
 *   testId?: string,
 * }} props
 */
export default function DateField({
  label,
  ariaLabel,
  value,
  onChange,
  min,
  max,
  required = false,
  clearable,
  helperText,
  describedBy: describedByProp,
  invalid = false,
  disabled = false,
  size = "sm",
  block = true,
  className = "",
  id: idProp,
  name,
  testId,
}) {
  const t = useTranslations("common.date_field");
  const autoId = useId();
  const id = idProp || autoId;
  const [open, setOpen] = useState(false);
  const selected = parseIsoDate(value);
  const minDate = parseIsoDate(min);
  const maxDate = parseIsoDate(max);
  /** @type {any[]} */
  const disabledDays = [];
  if (minDate) disabledDays.push({ before: minDate });
  if (maxDate) disabledDays.push({ after: maxDate });
  const canClear = clearable ?? !required;
  const describedBy = helperText ? `${id}-desc` : undefined;

  const pick = (/** @type {Date | undefined} */ d) => {
    // Pressing the chosen day again deselects it in DayPicker; a required
    // field keeps its day instead.
    if (!d && !canClear) return setOpen(false);
    onChange(d ? toIsoDate(d) : "");
    setOpen(false);
  };

  const field = (
    <>
      <div className={`relative ${block ? "w-full" : ""} ${className}`}>
        <button
          type="button"
          id={id}
          name={name}
          value={value || ""}
          data-testid={testId}
          data-value={value || ""}
          disabled={disabled}
          aria-label={ariaLabel ? `${ariaLabel}${selected ? `, ${formatHebrewDate(selected)}` : ""}` : undefined}
          aria-describedby={[`${id}-value`, describedBy, describedByProp].filter(Boolean).join(" ")}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className={`${fieldClasses({ size, invalid, block: true })} flex items-center justify-between gap-2 text-start`}
        >
          <span id={`${id}-value`} className={selected ? "" : "text-fg-muted"}>{selected ? formatHebrewDate(selected) : t("choose")}</span>
          <CalendarBlank aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted" />
        </button>
        {/* Keeps the browser's own «please fill» check on submit for a
            required field, as the native date field had. */}
        {required && (
          <input
            tabIndex={-1}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-0"
            required
            value={value || ""}
            onChange={() => {}}
            // The browser focuses this input on an empty submit; hand focus
            // to the visible button (opening here would reopen the calendar
            // each time it closes and returns focus).
            onFocus={() => document.getElementById(id)?.focus()}
          />
        )}
      </div>
      {open && (
        <Dialog open onClose={() => setOpen(false)} label={typeof label === "string" ? label : ariaLabel || t("choose")} size="sm" testId={testId ? `${testId}-calendar` : undefined}>
          <div className="flex flex-col items-center gap-3">
            <DayPicker
              mode="single"
              locale={he}
              dir="rtl"
              weekStartsOn={0}
              selected={selected}
              onSelect={pick}
              defaultMonth={selected || minDate || maxDate}
              startMonth={minDate}
              endMonth={maxDate}
              disabled={disabledDays}
              components={{ DayButton: selected ? ChosenFirst : TodayFirst }}
              // On the picker root itself: react-day-picker/style.css sets these
              // on .rdp-root, so a value on a parent never reaches the days.
              style={ACCENT}
            />
            <div className="flex w-full justify-end gap-2">
              {canClear && value && (
                <Button variant="ghost" size="sm" onClick={() => pick(undefined)} data-testid={testId ? `${testId}-clear` : undefined}>
                  {t("clear")}
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
  // No label and no hint: the caller owns the label (ui/DateTimeField, a
  // row with its own heading), so no second shell around the field.
  if (!label && !helperText) return field;
  return (
    <FieldShell id={id} label={label} required={required} message={helperText} describedById={describedBy} invalid={invalid}>
      {field}
    </FieldShell>
  );
}
