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
 * History:  MEH-4368 (creation). `filled`: the solid look of ui/PillChoice.jsx
 *           with a ✓ on each chosen one, beside a PillChoice question
 *           (PersonalMatchSheet.jsx, MEH-4821). `tiles`: the picture tiles
 *           of ui/PillChoice.jsx, where several may be chosen (PresenceOpening.jsx).
 */

import { Check } from "@phosphor-icons/react";

import { EQUAL_ROW, EQUAL_TILE, EQUAL_TILE_OFF, PILL, PILL_OFF, PILL_ON } from "@/components/ui/PillChoice";

// The dashboard chip look, one copy: ui/WeekdayChips.jsx imports these too.
export const CHIP =
  "inline-flex items-center justify-center min-h-touch min-w-11 rounded-full border px-3 py-2 text-sm text-text transition focus-ring";
export const CHIP_ON = "border-primary bg-green-50";
export const CHIP_OFF = "border-border bg-surface hover:border-primary";

/** @typedef {{ value: string, label: string, icon?: import("react").ReactNode }} ToggleOption */

/**
 * @param {{ labelledBy: string, describedBy?: string, options: ToggleOption[], value: string[],
 *   onToggle: (value: string) => void, testIdPrefix: string, busy?: boolean, filled?: boolean, tiles?: boolean, firstId?: string }} props
 *   firstId: an id on the first option, for a form that moves focus to an unanswered question.
 */
export default function ToggleChips({ labelledBy, describedBy, options, value, onToggle, testIdPrefix, busy = false, filled = false, tiles = false, firstId }) {
  return (
    <div role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} aria-busy={busy} className={tiles ? EQUAL_ROW : "flex flex-wrap gap-2"}>
      {options.map((option, at) => {
        const on = value.includes(option.value);
        return (
          <button
            key={option.value}
            id={at === 0 ? firstId : undefined}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(option.value)}
            className={tiles ? `${EQUAL_TILE} ${on ? PILL_ON : EQUAL_TILE_OFF}` : filled ? `${PILL} ${on ? PILL_ON : PILL_OFF}` : `${CHIP} ${on ? CHIP_ON : CHIP_OFF}`}
            data-testid={`${testIdPrefix}-${option.value}`}
          >
            {filled && on && <Check size={16} weight="bold" aria-hidden="true" className="me-1.5" />}
            {tiles && option.icon && <span className="inline-flex gap-1" aria-hidden="true">{option.icon}</span>}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
