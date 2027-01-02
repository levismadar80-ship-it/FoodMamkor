// @ts-check
"use client";

/**
 * Module:   DateCalendar
 * Purpose:  The month grid inside ui/DateField's dialog: React DayPicker
 *           (MIT) in the page's language and direction, week starting on Sunday.
 * Why:      its own module so DateField can load it on first open. DayPicker,
 *           date-fns and their CSS are ~22 KB gzip (one chunk, local build),
 *           which sat in the first load of every page with a date field,
 *           /producers included (its «למתי?» row), and broke that page's
 *           450 KB budget (60-first-load-js-budget).
 * Does NOT: open, close or hold the value — DateField does.
 * Related:  ui/DateField.jsx (loadCalendar).
 *
 * @param {{
 *   selected?: Date,
 *   onSelect: (d: Date | undefined) => void,
 *   minDate?: Date,
 *   maxDate?: Date,
 * }} props
 */
import { useLocale } from "next-intl";
import { DayPicker } from "react-day-picker";
// The one locale, not "react-day-picker/locale": that entry re-exports every
// date-fns locale (~190 modules), which a test runner loads in full.
import { he } from "react-day-picker/locale/he";
import { enGB } from "react-day-picker/locale/en-GB";
import "react-day-picker/style.css";
import { languageOf } from "@/i18n/languages";

const DAY_NAMES = { he, en: enGB };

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

// 44px, less only where seven of them are wider than the dialog: enlarged text
// widens its padding (ui/Dialog: at most 5vw + 7.5vw a side), not the screen.
const DAY_WIDTH = "min(44px, calc(75vw / 7))";

// A digit's own box is up to 1.47 of its size (Heebo), so at 200% text a row of
// 44px let the days of two weeks overlap by a pixel. At the usual size: 44px.
const DAY_HEIGHT = "max(44px, 1.6em)";

// At 200% text «24» is a pixel wider than its box, and the site's
// `overflow-wrap: break-word` (globals.css) put the 4 under the 2, over the week below.
const ONE_LINE = { day_button: { whiteSpace: /** @type {const} */ ("nowrap") } };

const ACCENT = /** @type {import("react").CSSProperties} */ ({
  "--rdp-accent-color": "rgb(var(--color-primary))",
  "--rdp-accent-background-color": "rgb(var(--color-primary) / 0.12)",
  "--rdp-day_button-height": DAY_HEIGHT,
  "--rdp-day-height": DAY_HEIGHT,
  "--rdp-day_button-width": DAY_WIDTH,
  "--rdp-day-width": DAY_WIDTH,
  // Letters at 200% on a 320px phone: without a ceiling the numbers of two days touch.
  fontSize: "min(1em, 7vw)",
  "--rdp-nav_button-height": "44px",
  "--rdp-nav_button-width": "44px",
  "--rdp-today-color": "rgb(var(--color-primary))",
});

/** @param {{ selected?: Date, onSelect: (d: Date | undefined) => void, minDate?: Date, maxDate?: Date }} props */
export default function DateCalendar({ selected, onSelect, minDate, maxDate }) {
  const { closest, dir } = languageOf(useLocale());
  /** @type {any[]} */
  const disabledDays = [];
  if (minDate) disabledDays.push({ before: minDate });
  if (maxDate) disabledDays.push({ after: maxDate });
  return (
    <DayPicker
      mode="single"
      // en-GB names a day «Tuesday, 1 December 2026»: the visible «1» is a word
      // of it, so "tap 1" works by voice (WCAG 2.5.3). The library's default
      // English says «December 1st», which hides it.
      locale={DAY_NAMES[closest]}
      dir={dir}
      weekStartsOn={0}
      selected={selected}
      onSelect={onSelect}
      defaultMonth={selected || minDate || maxDate}
      startMonth={minDate}
      endMonth={maxDate}
      disabled={disabledDays}
      components={{ DayButton: selected ? ChosenFirst : TodayFirst }}
      // On the picker root itself: react-day-picker/style.css sets these
      // on .rdp-root, so a value on a parent never reaches the days.
      style={ACCENT}
      styles={ONE_LINE}
    />
  );
}
