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
 *           (rule of two, MEH-3612) · MEH-4600 `layout="strip"`: one row of
 *           compact two-line tiles that scrolls sideways on a phone (the
 *           order sheet's days: weekday above the date, as Ontopo and Wolt)
 */

import { useEffect, useRef } from "react";

// REUSES: components/public/ProductGroupChips.jsx:18 — the pill look.
const PILL =
  "inline-flex items-center justify-center min-h-touch px-3.5 rounded-full border text-sm transition focus-visible:ring-2 focus-visible:ring-primary";
const ON = "bg-primary text-white border-primary";
const OFF = "bg-surface-card text-text border-border hover:border-primary/40";
// MEH-4600: a day tile. On a phone the tiles share the row (a week fits at
// 360px) and never go under the 44px tap target, past which the row scrolls;
// from sm up each is a fixed 56px and the row wraps.
const TILE =
  "flex-1 basis-0 sm:flex-none sm:w-14 snap-start inline-flex flex-col items-center justify-center gap-0.5 min-h-touch min-w-touch py-1.5 rounded-xl border transition focus-visible:ring-2 focus-visible:ring-primary";
// One row; on a phone it scrolls sideways, from sm up (a mouse, no swipe) it wraps.
const STRIP = "flex gap-1.5 overflow-x-auto snap-x pb-1 sm:flex-wrap sm:overflow-visible";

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

/** @typedef {{ value: string, label: string, group?: string, ariaLabel?: string, top?: string }} PillOption */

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
 * @param {{ label: string, value: string, options: PillOption[], onChange: (v: string) => void, testId: string, hideLabel?: boolean, required?: boolean, focusAt?: number, layout?: "pills" | "strip" }} props
 *   layout "strip": tiles in one row, each `top` (small) above its `label`.
 */
export default function PillChoice({ label, value, options, onChange, testId, hideLabel = false, required = false, focusAt = -1, layout = "pills" }) {
  const strip = layout === "strip";
  const group = useRef(/** @type {HTMLDivElement | null} */ (null));
  const stop = Math.max(0, options.findIndex((option) => option.value === value));
  useEffect(() => {
    // MEH-3658: «מועדים נוספים» unmounts on click, so focus goes to the first new slot.
    if (focusAt >= 0) /** @type {HTMLElement | undefined} */ (group.current?.querySelectorAll("[role=radio]")[focusAt])?.focus();
  }, [focusAt]);
  useEffect(() => {
    // MEH-4600: the picked tile stays in view when the row scrolls sideways.
    if (!strip) return;
    const on = /** @type {HTMLElement | null | undefined} */ (group.current?.querySelector('[aria-checked="true"]'));
    on?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [strip, value]);
  /** @param {import("react").KeyboardEvent<HTMLButtonElement>} event @param {number} at */
  const onKey = (event, at) => {
    const step = arrowStep(event.key, event.currentTarget);
    if (!step) return;
    event.preventDefault();
    const to = (at + step + options.length) % options.length;
    onChange(options[to].value);
    /** @type {HTMLElement | undefined} */ (group.current?.querySelectorAll("[role=radio]")[to])?.focus();
  };
  return (
    <div>
      {!hideLabel && <p className="text-sm font-medium text-text mb-2" aria-hidden="true">{label}</p>}
      <div ref={group} role="radiogroup" aria-label={label} aria-required={required || undefined} className="space-y-3" data-testid={testId}>
        {runs(options).map((run) => (
          <div key={run.at}>
            {run.group && <p className="text-xs font-medium text-fg-muted mb-1.5" aria-hidden="true" data-testid={`${testId}-day`}>{run.group}</p>}
            <div className={strip ? STRIP : "flex flex-wrap gap-2"}>
              {run.options.map((option, i) => {
                const at = run.at + i;
                const on = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={option.ariaLabel}
                    tabIndex={at === stop ? 0 : -1}
                    data-value={option.value}
                    onClick={() => onChange(option.value)}
                    onKeyDown={(event) => onKey(event, at)}
                    className={`${strip ? TILE : PILL} ${on ? ON : OFF}`}
                  >
                    {strip ? (
                      <>
                        <span className={`text-xs leading-none ${on ? "text-white/85" : "text-fg-muted"}`}>{option.top}</span>
                        <span className="text-sm font-semibold leading-tight tabular-nums">{option.label}</span>
                      </>
                    ) : (
                      option.label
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
