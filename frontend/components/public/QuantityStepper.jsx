// @ts-check
/**
 * Module:   QuantityStepper
 * Purpose:  The one − n + control of the site: two round icon buttons with the
 *           number between them, in a labelled group, the number read out when
 *           it changes. The cart and product rows, a dish's options and its
 *           amount, a recipe's servings.
 * Does NOT: know what it counts. Limits, steps, stock, the bin at the last one
 *           and where focus goes stay with the caller (public/OrderStepper.jsx,
 *           public/DishChoiceBlock.jsx, public/RecipeDetail.jsx); it draws the
 *           buttons it is given.
 * Related:  ui/IconButton.jsx (each button, 44px hit area). Not in ui/ and
 *           not in components/CLAUDE.md: that file is at its size cap; the
 *           one-owner-per-job row points every copy here.
 * History:  MEH-4821 (1/1/2027, Sapir "מאשרת תתקן את הכל"): four hand-written
 *           copies folded into this one; one-owner-per-job `quantity-stepper`.
 */
import { Minus, Plus } from "@phosphor-icons/react";

import IconButton from "@/components/ui/IconButton";

const STEPPER_ROUND = "size-touch flex items-center justify-center rounded-full focus-ring disabled:opacity-50 aria-disabled:opacity-50";
const ICON = 16;

/**
 * @typedef {{ label: string, onPress: () => void, disabled?: boolean, testId?: string, icon?: import("react").ReactNode }} StepButton
 */

/**
 * One of the two buttons. `keepFocus`: aria-disabled in place of disabled, so
 * a button that turns itself off under the finger keeps keyboard focus.
 * @param {{ button: StepButton, glyph: import("react").ReactNode, className: string, keepFocus: boolean }} props
 */
function StepperButton({ button, glyph, className, keepFocus }) {
  const off = Boolean(button.disabled);
  const state = keepFocus ? { "aria-disabled": off } : { disabled: off };
  return (
    <IconButton
      className={className}
      label={button.label}
      onClick={() => !off && button.onPress()}
      data-testid={button.testId}
      {...state}
    >
      {button.icon ?? glyph}
    </IconButton>
  );
}

/**
 * @param {{
 *   value: number,
 *   label: string,
 *   less: StepButton,
 *   more: StepButton,
 *   className?: string,
 *   buttonClassName?: string,
 *   valueClassName?: string,
 *   valueTestId?: string,
 *   iconSize?: number,
 *   keepFocus?: boolean,
 *   testId?: string,
 *   describedBy?: string,
 * }} props
 *   `label`: the group's name (the product, the option, «כמות»).
 */
export default function QuantityStepper({
  value, label, less, more, className = "flex items-center gap-1", buttonClassName = STEPPER_ROUND,
  valueClassName = "min-w-[1.5rem] text-center tabular-nums", valueTestId, iconSize = ICON, keepFocus = false, testId, describedBy,
}) {
  return (
    <span role="group" aria-label={label} aria-describedby={describedBy} className={className} data-testid={testId}>
      {/* «−» first: in RTL it lands on the right and «+» on the left (placement A, Sapir 14/11). */}
      <StepperButton button={less} glyph={<Minus size={iconSize} weight="bold" aria-hidden="true" />} className={buttonClassName} keepFocus={keepFocus} />
      <span className={valueClassName} aria-live="polite" data-testid={valueTestId}>{value}</span>
      <StepperButton button={more} glyph={<Plus size={iconSize} weight="bold" aria-hidden="true" />} className={buttonClassName} keepFocus={keepFocus} />
    </span>
  );
}
