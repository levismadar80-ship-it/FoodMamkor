// @ts-check
"use client";
/**
 * Module:   ToggleChips
 * Purpose:  Pick several options from a short closed list, as chips that each
 *           toggle (aria-pressed), in one labelled group.
 * Does NOT: hold the value, cap how many may be picked or say why a pick is
 *           refused: the host field does (CuisineStylesField's limit line).
 *           One choice among a few is ui/PillChoice.jsx; days of the week are
 *           ui/WeekdayChips.jsx (its own mask and short labels).
 * Related:  app/[locale]/producer/dashboard/edit/cards/CuisineStylesField.jsx
 * History:  MEH-4368 (creation).
 */

// REUSES: components/ui/WeekdayChips.jsx:24-27 — the dashboard chip look.
const CHIP =
  "inline-flex items-center justify-center min-h-touch min-w-11 rounded-full border px-3 py-2 text-sm text-text transition focus-ring";
const ON = "border-primary bg-green-50";
const OFF = "border-border bg-surface hover:border-primary";

/** @typedef {{ value: string, label: string }} ToggleOption */

/**
 * @param {{ labelledBy: string, describedBy?: string, options: ToggleOption[], value: string[],
 *   onToggle: (value: string) => void, testIdPrefix: string, busy?: boolean }} props
 */
export default function ToggleChips({ labelledBy, describedBy, options, value, onToggle, testIdPrefix, busy = false }) {
  return (
    <div role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} aria-busy={busy} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const on = value.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(option.value)}
            className={`${CHIP} ${on ? ON : OFF}`}
            data-testid={`${testIdPrefix}-${option.value}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
