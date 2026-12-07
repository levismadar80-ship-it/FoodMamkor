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

// The dashboard chip look, one copy: ui/WeekdayChips.jsx imports these too.
export const CHIP =
  "inline-flex items-center justify-center min-h-touch min-w-11 rounded-full border px-3 py-2 text-sm text-text transition focus-ring";
export const CHIP_ON = "border-primary bg-green-50";
export const CHIP_OFF = "border-border bg-surface hover:border-primary";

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
            className={`${CHIP} ${on ? CHIP_ON : CHIP_OFF}`}
            data-testid={`${testIdPrefix}-${option.value}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
