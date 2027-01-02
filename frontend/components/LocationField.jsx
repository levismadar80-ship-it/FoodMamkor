// @ts-check
/**
 * Module:   LocationField
 * Purpose:  The small label-and-hint wrapper and the text input that every
 *           field of LocationsEditor's form uses.
 */
import { forwardRef } from "react";
import Input from "@/components/ui/Input";
import { uiNames } from "@/components/ui/UiNames";

// MEH-1563: `hint` renders the field's "where it appears" / explanation line
// under the input. Omitted → nothing renders (fields whose guidance is carried
// by the card intro alone). The hint sits OUTSIDE the <label> on purpose: an
// implicit label contributes its whole text to the control's accessible name,
// so an in-label hint would make a screen reader announce the select as
// "דיוק מדויק — הלקוחות יראו סיכה…". REUSES: edit/cards.jsx:801-802 — same
// label/`*_where`-sibling split.
/** @param {{ label: any, hint?: any, children: any }} props */
export function Field({ label, hint, children }) {
  return (
    <div className="text-xs">
      <label className="block">
        <span className="mb-1 block font-medium text-fg-muted">{label}</span>
        {children}
      </label>
      {hint ? (
        <span className="mt-1 block text-xs text-fg-muted">{uiNames(hint)}</span>
      ) : null}
    </div>
  );
}

// MEH-2144: forwardRef so the same-city clash can focus תווית after revealing
// the disclosure. Written on React 18.3.1, where `ref` was not a plain prop, so
// forwardRef was required; on 19 (MEH-1522) it still works and is kept. Every
// existing call site passes no ref and is unaffected.
/**
 * @typedef {{ value?: any, onChange?: (e: any) => void, type?: string,
 *   inputMode?: any, testid?: string, placeholder?: string, maxLength?: number }} TextInputProps
 */
export const TextInput = forwardRef(/** @type {(props: TextInputProps, ref: any) => any} */ (function TextInput(
  { value, onChange, type = "text", inputMode, testid, placeholder, maxLength },
  ref,
) {
  return (
    // eslint-disable-next-line design-system/no-placeholder-as-label -- every caller wraps TextInput in the local <Field>, which is a <label>
    <Input inline size="sm"
      ref={ref}
      type={type}
      inputMode={inputMode}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      maxLength={maxLength}
      data-testid={testid}
      className="w-full"
    />
  );
}));
