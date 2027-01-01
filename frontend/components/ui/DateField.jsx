// @ts-check
"use client";

/**
 * Module:   DateField
 * Purpose:  The one date field of the site: a button that reads like a field
 *           («יום ה׳, 17.12.2026») and opens a month calendar in the page's language
 *           (React DayPicker, MIT, in ui/DateCalendar, loaded on first
 *           use) in ui/Dialog. The value is the string a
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
import { useLocale, useTranslations } from "next-intl";
import { CalendarBlank } from "@phosphor-icons/react";

import Button from "./Button";
import Dialog from "./Dialog";
import { FieldShell, fieldClasses } from "./field";
import InlineMessage from "./InlineMessage";
import { dateTimeFormat } from "@/lib/intl-cache";
import { isDefaultLocale, languageOf } from "@/i18n/languages";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NOON = 12;

/** «YYYY-MM-DD» → a Date at local noon, or undefined. @param {string | undefined} s */
export function parseIsoDate(s) {
  const m = ISO_DATE.exec(s || "");
  if (!m || m[1] === "0000") return undefined;
  const date = new Date(0);
  date.setHours(NOON, 0, 0, 0);
  date.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return toIsoDate(date) === s ? date : undefined;
}

/** A Date → «YYYY-MM-DD» in local time. @param {Date} d */
export function toIsoDate(d) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).padStart(4, "0")}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// The calendar (DayPicker, date-fns, its CSS) is loaded on first use, not
// with the page: a date field sits on public pages (/producers «למתי?»), and
// the grid only matters once she opens it. Hover or focus starts the load, so
// it is usually in by the time she presses.
/** @type {any} */
let Calendar = null;
/** @type {Promise<any> | null} */
let calendarLoad = null;
export function loadCalendar() {
  calendarLoad ??= import("./DateCalendar").then(
    (m) => {
      Calendar = m.default;
    },
    (err) => {
      calendarLoad = null; // a failed chunk is tried again on the next press
      throw err;
    },
  );
  return calendarLoad;
}

const DISPLAY_OPTIONS = /** @type {const} */ ({ weekday: "short", day: "numeric", month: "numeric", year: "numeric" });

// The month as a word in any other language: 12/11 is read as two different days.
const MONTH_IN_WORDS = /** @type {const} */ ({ ...DISPLAY_OPTIONS, month: "short" });

/** «יום ה׳, 17.12.2026»; on /en «Thu, Dec 17, 2026». @param {Date} d @param {string} [locale] */
export function formatFieldDate(d, locale) {
  return dateTimeFormat(languageOf(locale).dateTag, isDefaultLocale(locale) ? DISPLAY_OPTIONS : MONTH_IN_WORDS).format(d);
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
  const locale = useLocale();
  const autoId = useId();
  const id = idProp || autoId;
  const [open, setOpen] = useState(false);
  const selected = parseIsoDate(value);
  const minDate = parseIsoDate(min);
  const maxDate = parseIsoDate(max);
  const canClear = clearable ?? !required;
  const describedBy = helperText ? `${id}-desc` : undefined;
  // What the browser refused on send, and for which value: choosing a day
  // clears it. The browser's own bubble closes when focus moves from the
  // hidden input to the button, so without this a missing day said nothing.
  const [refused, setRefused] = useState(/** @type {{ value: string, key: "required" | "out_of_range" } | null} */ (null));
  const problem = refused && refused.value === (value || "") ? refused.key : null;
  const bad = invalid || !!problem;

  // Open only once the grid is in, so the dialog mounts with the day to
  // focus (ui/Dialog focuses `data-autofocus` on mount).
  const openCalendar = () => {
    if (Calendar) return setOpen(true);
    // A chunk that failed to load leaves the field closed; the next press
    // tries again (loadCalendar forgets the failure).
    loadCalendar().then(() => setOpen(true), () => {});
  };
  const preload = () => {
    loadCalendar().catch(() => { /* only a preload: the tap loads it again, and loadCalendar forgets the failure */ });
  };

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
        {/* eslint-disable-next-line jsx-a11y/role-supports-aria-props -- aria-invalid on the button: screen readers announce it, and an e2e reads it */}
        <button
          type="button"
          id={id}
          value={value || ""}
          data-testid={testId}
          data-value={value || ""}
          disabled={disabled}
          aria-label={ariaLabel ? `${ariaLabel}${selected ? `, ${formatFieldDate(selected, locale)}` : ""}` : undefined}
          aria-describedby={[`${id}-value`, problem && `${id}-problem`, describedBy, describedByProp].filter(Boolean).join(" ")}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-invalid={bad || undefined}
          onPointerEnter={preload}
          onFocus={preload}
          onClick={openCalendar}
          className={`${fieldClasses({ size, invalid: bad, block: true })} flex items-center justify-between gap-2 text-start`}
        >
          <span id={`${id}-value`} className={selected ? "" : "text-fg-muted"}>{selected ? formatFieldDate(selected, locale) : t("choose")}</span>
          <CalendarBlank aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted" />
        </button>
        {/* Keep native required/range/disabled validation and form submission.
            DayPicker alone cannot validate an old controlled value. */}
        {(required || min || max || name) && (
          <input
            type="date"
            name={name}
            min={min}
            max={max}
            disabled={disabled}
            tabIndex={-1}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-0"
            required={required}
            value={value || ""}
            onChange={() => {}}
            onInvalid={(event) => {
              const proxy = event.currentTarget;
              setRefused({ value: value || "", key: proxy.validity.valueMissing ? "required" : "out_of_range" });
              const doc = proxy.ownerDocument;
              // Wait until native validation has chosen which invalid field
              // to focus. Do not take focus from another field or open a picker.
              doc.defaultView?.requestAnimationFrame(() => {
                if (!proxy.isConnected || doc.activeElement !== proxy) return;
                const button = doc.getElementById(id);
                if (button?.getAttribute("aria-expanded") === "false") button.focus();
              });
            }}
          />
        )}
        {problem && (
          <InlineMessage id={`${id}-problem`} className="mt-1" data-testid={testId ? `${testId}-problem` : undefined}>{t(problem)}</InlineMessage>
        )}
      </div>
      {open && Calendar && (
        <Dialog open onClose={() => setOpen(false)} label={typeof label === "string" ? label : ariaLabel || t("choose")} size="sm" testId={testId ? `${testId}-calendar` : undefined}>
          <div className="flex flex-col items-center gap-3">
            <Calendar selected={selected} onSelect={pick} minDate={minDate} maxDate={maxDate} />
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
