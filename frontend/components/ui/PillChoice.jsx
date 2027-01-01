// @ts-check
"use client";
/**
 * Module:   PillChoice
 * Purpose:  One choice among a few, shown as pill buttons: the ARIA radio
 *           pattern (one tab stop, arrow keys move and pick). Options with a
 *           `group` sit under that group's heading.
 * Does NOT: hold the value or decide the options (the caller passes both).
 * Related:  components/public/OrderSheetChoices.jsx (pickup or delivery),
 *           components/public/OrderSheetSlots.jsx (day and time),
 *           app/[locale]/register/producer/steps/DetailsStep.jsx (fixed hours
 *           or by arrangement, MEH-4006)
 * History:  MEH-3658 (creation, inside OrderSheetChoices.jsx) · MEH-4004 day
 *           groups · MEH-4006 moved to ui/ when /join became its second user
 *           (rule of two, MEH-3612) · MEH-4600 `layout="grid"` for the times (equal columns) · `layout="strip"`: one row of
 *           compact two-line tiles that scrolls sideways on a phone (the
 *           order sheet's days: weekday above the date, as Ontopo and Wolt)
 *           · MEH-3080 `layout="tiles"` (equal tiles in one row, glyph above
 *           the words: «איך מקבלים?» on the home page)
 */

import { useEffect, useRef } from "react";
import { CheckCircle } from "@phosphor-icons/react";

// REUSES: components/public/ProductGroupChips.jsx:18 — the pill look.
export const PILL =
  "inline-flex items-center justify-center min-h-touch px-3.5 rounded-full border text-sm transition focus-visible:ring-2 focus-visible:ring-primary";
export const PILL_ON = "bg-primary text-white border-primary";
export const PILL_OFF = "bg-surface-card text-text border-border hover:border-primary/40";
// A choice that cannot be taken but still answers a tap (a full time slot:
// the tap shows what is open instead). Dashed and faded, still 44px.
const MUTED = "bg-surface text-fg-muted border-dashed border-border";
// MEH-4600: a day tile, at least 48px wide (the date «21.12» fits; a longer
// word like «Tomorrow» widens its own tile) and 44px+ high. On a phone a
// cut-off last tile says the row scrolls sideways, as on Ontopo.
const TILE =
  "shrink-0 min-w-12 px-1 snap-start inline-flex flex-col items-center justify-center gap-0.5 min-h-touch py-1.5 rounded-md border transition focus-visible:ring-2 focus-visible:ring-primary";
// One row; on a phone it scrolls sideways, from sm up (a mouse, no swipe) it wraps.
const STRIP = "flex gap-1.5 overflow-x-auto snap-x scroll-px-0.5 p-0.5 pb-1 sm:flex-wrap sm:overflow-visible";
// The pictures' row: room for the focus ring, which stands off the picture.
const PICTURES = "flex gap-1.5 overflow-x-auto snap-x scroll-px-1 p-1 sm:flex-wrap sm:overflow-visible";
// Equal columns for a list of like options (the times of a day): every pill is
// as wide as its column, so the rows line up whatever the digits. A column is
// 8rem at least; a 390 phone sheet gets 2, a wider one 3 or more.
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2";
const TIME =
  "w-full inline-flex flex-col items-center justify-center min-h-touch px-3 rounded-md border text-sm font-semibold tabular-nums transition focus-visible:ring-2 focus-visible:ring-primary";
// Tiles: equal columns of one row, the glyph above the words (Sapir 15/12).
export const EQUAL_TILE =
  "flex w-full min-h-touch flex-col items-center justify-center gap-1 rounded-lg border px-1 py-1.5 text-center text-sm leading-tight transition focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";
// Pictures: the options are what they look like, in one row that scrolls
// sideways on a phone; a ring marks the picked one (MEH-4467, the story designs).
const PICTURE = "shrink-0 snap-start rounded-md border-2 p-0.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";
export const EQUAL_TILE_OFF = "text-text border-border hover:border-primary/40";
export const EQUAL_ROW = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(5rem,33%_-_0.25rem)),1fr))] gap-1.5";
/** The row and the button of each layout. */
const LAYOUT = {
  pills: { row: "flex flex-wrap gap-2", button: PILL },
  strip: { row: STRIP, button: TILE },
  // Sapir 15/12: the times look like the day tiles above them (same chip corners,
  // same weight, same picked colour), not like the rounder chips elsewhere.
  grid: { row: GRID, button: TIME },
  // MEH-3080: equal tiles, the glyph above the words (home «איך מקבלים?»).
  // Three beside each other; one under the other when enlarged text no longer fits a third.
  tiles: { row: EQUAL_ROW, button: EQUAL_TILE, off: EQUAL_TILE_OFF },
  pictures: { row: PICTURES, button: PICTURE, on: "border-primary", off: "border-transparent hover:border-primary/40" },
};


const NEXT_KEYS = { ArrowDown: 1, ArrowUp: -1 };

/**
 * Which way an arrow key moves: down/up always; left/right by the text
 * direction (in RTL the left arrow goes to the next option).
 * @param {string} key @param {Element} el
 */
function arrowStep(key, el) {
  if (key in NEXT_KEYS) return NEXT_KEYS[/** @type {keyof typeof NEXT_KEYS} */ (key)];
  if (key !== "ArrowLeft" && key !== "ArrowRight") return 0;
  const rtl = el.closest("[dir]")?.getAttribute("dir") === "rtl";
  return (key === "ArrowLeft") === rtl ? 1 : -1;
}

/** @typedef {{ value: string, label: string, group?: string, ariaLabel?: string, top?: string, muted?: boolean, sub?: string, icon?: import("react").ReactNode, wide?: boolean }} PillOption
 * `top` is read only by `layout="strip"`, `sub` (a second, smaller line) by `layout="grid"` and `layout="tiles"`; `icon` (decorative, above the label) and `wide` (a tile that takes the whole row) only by `layout="tiles"`; `icon` alone by `layout="pictures"`. */

/**
 * Consecutive options of the same group, with the index of the first.
 * @param {PillOption[]} options
 * @returns {{ group: string, at: number, options: PillOption[] }[]}
 */
function runs(options) {
  /** @type {{ group: string, at: number, options: PillOption[] }[]} */
  const out = [];
  options.forEach((option, at) => {
    const last = out[out.length - 1];
    const group = option.group ?? "";
    if (last && last.group === group) last.options.push(option);
    else out.push({ group, at, options: [option] });
  });
  return out;
}

/**
 * One choice among a few, as buttons. The ARIA radio pattern: one tab stop
 * (the picked option, or the first), arrow keys move and pick.
 * Options that carry a `group` are shown under that group's heading, once
 * per run of the same group (MEH-4004: the day above its times); they stay
 * one radiogroup, so the arrow keys still walk every option.
 * @template {string} [V=string]
 * @param {{ label: string, value: V, options: PillOption[], onChange: (v: V) => void, testId: string, hideLabel?: boolean, required?: boolean, focusAt?: number, layout?: "pills" | "strip" | "grid" | "tiles" | "pictures" }} props
 *   layout "strip": tiles in one row, each `top` (small) above its `label`.
 *   layout "grid": equal-width pills in equal columns, digits in tabular figures.
 *   layout "tiles": three equal tiles a row, an optional glyph above the label.
 *   layout "pictures": only each option's `icon`, a picture; its `label` is read aloud.
 */
export default function PillChoice({ label, value, options, onChange, testId, hideLabel = false, required = false, focusAt = -1, layout = "pills" }) {
  const strip = layout === "strip";
  const tiles = layout === "tiles";
  const pictures = layout === "pictures";
  const look = LAYOUT[layout] ?? LAYOUT.pills;
  const group = useRef(/** @type {HTMLDivElement | null} */ (null));
  const stop = Math.max(0, options.findIndex((option) => option.value === value));
  useEffect(() => {
    // MEH-3658: «מועדים נוספים» unmounts on click, so focus goes to the first new slot.
    if (focusAt >= 0) /** @type {HTMLElement | undefined} */ (group.current?.querySelectorAll("[role=radio]")[focusAt])?.focus();
  }, [focusAt]);
  const inView = useRef(value);
  useEffect(() => {
    // MEH-4600: the picked tile stays in view when the row scrolls sideways.
    if (!strip && !pictures) return;
    // Pictures stand in the page, not in a sheet: opening it must not scroll down to them.
    if (pictures && inView.current === value) return;
    inView.current = value;
    const on = /** @type {HTMLElement | null | undefined} */ (group.current?.querySelector('[aria-checked="true"]'));
    on?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [strip, pictures, value]);
  /** @param {import("react").KeyboardEvent<HTMLButtonElement>} event @param {number} at */
  const onKey = (event, at) => {
    const step = arrowStep(event.key, event.currentTarget);
    if (!step) return;
    event.preventDefault();
    const to = (at + step + options.length) % options.length;
    onChange(/** @type {V} */ (options[to].value));
    /** @type {HTMLElement | undefined} */ (group.current?.querySelectorAll("[role=radio]")[to])?.focus();
  };
  return (
    <div>
      {!hideLabel && <p className="text-sm font-medium text-text mb-2" aria-hidden="true">{label}</p>}
      <div ref={group} role="radiogroup" aria-label={label} aria-required={required || undefined} className="space-y-3" data-testid={testId}>
        {runs(options).map((run) => (
          <div key={run.at}>
            {run.group && <p className="text-xs font-medium text-fg-muted mb-1.5" aria-hidden="true" data-testid={`${testId}-day`}>{run.group}</p>}
            <div className={look.row}>
              {run.options.map((option, i) => {
                const at = run.at + i;
                const on = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={option.ariaLabel ?? (pictures ? option.label : undefined)}
                    tabIndex={at === stop ? 0 : -1}
                    data-value={option.value}
                    onClick={() => onChange(/** @type {V} */ (option.value))}
                    onKeyDown={(event) => onKey(event, at)}
                    className={`${look.button} ${tiles && option.sub ? "relative" : ""} ${on ? (look.on ?? PILL_ON) : option.muted ? MUTED : (look.off ?? PILL_OFF)} ${tiles && option.wide ? "col-span-full" : ""}`}
                  >
                    {pictures ? option.icon : strip ? (
                      <>
                        <span className={`text-xs leading-none ${on ? "text-white" : "text-fg-muted"}`}>{option.top}</span>
                        <span className="text-sm font-semibold leading-tight tabular-nums">{option.label}</span>
                      </>
                    ) : (
                      <>
                        {tiles && option.icon && <span className="inline-flex gap-1 [&>svg]:size-6" aria-hidden="true">{option.icon}</span>}
                        {/* A tile with a second line carries numbers to compare: the picked one is also ticked. */}
                        {tiles && option.sub && on && <CheckCircle data-testid="pill-tick" size={20} weight="fill" className="absolute -top-2 -end-1.5 rounded-full bg-surface text-primary" aria-hidden="true" />}
                        {option.label}
                        {option.sub && <span className="text-xs font-medium leading-tight">{option.sub}</span>}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
