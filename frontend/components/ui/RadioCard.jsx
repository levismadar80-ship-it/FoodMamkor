// @ts-check
/**
 * RadioCard — one option of a radio group, as a bordered row (MEH-3180).
 *
 * Module:   RadioCard
 * Purpose:  A radio button, its label and an optional line under it, in one
 *           tappable row that turns green when picked. The caller wraps the
 *           options in a <fieldset> with a <legend>.
 * Does NOT: hold the group's state or its legend; a short on/off choice with
 *           no explanation is PillChoice; a list that folds to the option
 *           picked is ChoiceDisclosure. Here every option stays on screen,
 *           because the choice is about money and nothing is preselected.
 * Related:  ui/Checkbox.jsx (the input and its row),
 *           components/producer/BillingTrackChoice.jsx.
 * History:  MEH-3180 (creation).
 *
 * @example
 * <RadioCard id="a" name="how" value="a" label="..." hint="..." checked onPick={pick} />
 */

import Checkbox from "@/components/ui/Checkbox";
import { uiNames } from "@/components/ui/UiNames";

// The row itself, also for a choice that acts on the tap (the presence check).
export const CHOICE_ROW = "flex items-start gap-3 rounded-sm border px-3 py-3";
export const CHOICE_ROW_ON = "border-primary bg-green-50";
export const CHOICE_ROW_OFF = "border-border bg-surface";

/**
 * @param {{
 *   id: string,
 *   name: string,
 *   value: string,
 *   label: import("react").ReactNode,
 *   hint?: import("react").ReactNode,
 *   hintSize?: "xs" | "sm",
 *   checked: boolean,
 *   disabled?: boolean,
 *   onPick: (value: any) => void,
 * }} props
 */
export default function RadioCard({ id, name, value, label, hint, hintSize = "xs", checked, disabled = false, onPick }) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <Checkbox
      radio
      id={id}
      name={name}
      value={value}
      checked={checked}
      disabled={disabled}
      aria-describedby={hintId}
      onChange={() => onPick(value)}
      className={`${CHOICE_ROW} ${checked ? CHOICE_ROW_ON : CHOICE_ROW_OFF} ${disabled ? "" : "hover:border-primary"}`}
    >
      <span className="min-w-0">
        <span className="block font-medium text-text">{label}</span>
        {hint && (
          <span id={hintId} className={`block ${hintSize === "sm" ? "text-sm" : "text-xs"} text-fg-muted mt-0.5`}>
            {uiNames(hint)}
          </span>
        )}
      </span>
    </Checkbox>
  );
}
