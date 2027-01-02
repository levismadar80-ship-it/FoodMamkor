// @ts-check
/**
 * Module:   HoursRange
 * Purpose:  One «from – to» row of hours in an editor, with the cross that
 *           takes the row out. The opening hours of a place, the order hours and
 *           the special days each built it, with two gaps and two crosses.
 * Does NOT: hold a value, or say what is wrong with it: the editor does.
 * Related:  ui/TimeOfDaySelect.jsx
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import { X } from "@phosphor-icons/react";
import IconButton from "./IconButton";
import TimeOfDaySelect from "./TimeOfDaySelect";

/** @param {{ from: string, to: string, onChange: (patch: { from?: string, to?: string }) => void, fromLabel: string, toLabel: string,
 *   onRemove?: (() => void) | null, removeLabel?: string, removeTestId?: string }} props `onRemove` null: the last row, which stays */
export default function HoursRange({ from, to, onChange, fromLabel, toLabel, onRemove = null, removeLabel, removeTestId }) {
  return (
    <div className="flex items-center gap-1">
      {/* HH:MM–HH:MM reads left to right on the RTL page. rtl-ok */}
      <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
        <TimeOfDaySelect value={from} onChange={(/** @type {string} */ v) => onChange({ from: v })} ariaLabel={fromLabel} />
        <span aria-hidden="true" className="text-fg-muted">–</span>
        <TimeOfDaySelect value={to} onChange={(/** @type {string} */ v) => onChange({ to: v })} ariaLabel={toLabel} />
      </div>
      {onRemove && (
        <IconButton onClick={onRemove} label={removeLabel ?? ""} data-testid={removeTestId} className="text-fg-muted transition hover:text-text">
          <X size={14} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}
