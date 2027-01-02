// @ts-check
/**
 * Module:   CheckGroup
 * Purpose:  A short list of ticks in a row that wraps (the days of a delivery,
 *           the towns of a day), under its legend. Three editors drew it.
 * Does NOT: own the values, or the message: `invalid` and `describedBy` only mark.
 * Related:  ui/Checkbox.jsx · ui/ToggleChips.jsx (the same as pressed chips)
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import Checkbox from "./Checkbox";

/**
 * @param {{ legend?: import("react").ReactNode, items: readonly string[], nameOf: (item: string) => import("react").ReactNode, checked: readonly string[],
 *   onToggle: (item: any) => void, testId: string, disabled?: boolean, invalid?: boolean, describedBy?: string, ariaOf?: (item: string) => string, firstId?: string }} props
 *   legend — left out when the group stands in a fieldset of its own
 */
export default function CheckGroup({ legend, items, nameOf, checked, onToggle, testId, disabled = false, invalid = false, describedBy, ariaOf, firstId }) {
  const list = (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {items.map((item, i) => (
        <li key={item}>
          <Checkbox id={i === 0 ? firstId : undefined} className="inline-flex items-center gap-1.5 text-sm" checked={checked.includes(item)} disabled={disabled}
            invalid={invalid} aria-describedby={describedBy} aria-label={ariaOf?.(item)} onChange={() => onToggle(item)} data-testid={`${testId}-${item}`}>
            {nameOf(item)}
          </Checkbox>
        </li>
      ))}
    </ul>
  );
  if (!legend) return list;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-xs font-medium text-fg-muted">{legend}</legend>
      {list}
    </fieldset>
  );
}
