// @ts-check

/**
 * RadioCard — one option of a radio group, as a bordered row (MEH-3180).
 *
 * Module:   RadioCard
 * Purpose:  A radio button, its label and an optional line under it, in one
 *           tappable row that turns green when picked. The caller wraps the
 *           options in a <fieldset> with a <legend>.
 * Does NOT: hold the group's state or its legend; a short on/off choice with
 *           no explanation is PillChoice.
 * Related:  components/RegistrationMethodField.jsx (the look comes from it),
 *           components/producer/BillingTrackChoice.jsx.
 * History:  MEH-3180 (creation: the second place that needed this row).
 *
 * @example
 * <RadioCard id="a" name="how" value="a" label="..." hint="..." checked onPick={pick} />
 *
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
    <label
      htmlFor={id}
      className={`flex items-start gap-3 rounded-sm border px-3 py-3 min-h-touch ${
        checked ? "border-primary bg-green-50" : "border-border bg-surface"
      } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:border-primary"}`}
    >
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        aria-describedby={hintId}
        onChange={() => onPick(value)}
        className="mt-1 accent-primary"
      />
      <span className="min-w-0">
        <span className="block font-medium text-text">{label}</span>
        {hint && (
          <span id={hintId} className={`block ${hintSize === "sm" ? "text-sm" : "text-xs"} text-fg-muted mt-0.5`}>
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}
