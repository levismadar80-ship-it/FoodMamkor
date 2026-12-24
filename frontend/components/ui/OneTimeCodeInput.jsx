// @ts-check
"use client";
/**
 * Module:   OneTimeCodeInput
 * Purpose:  The one field for the six digits we send by SMS or email. The
 *           phone offers its digit pad and the code from the message, and a
 *           pasted «123 456» or «123-456» keeps all six digits: everything
 *           that is not a digit goes before the cut, which a `maxLength`
 *           attribute would do the other way round.
 * Does NOT: send, check or time the code, or submit when it is full (the
 *           caller does). Not for a passkey recovery code, which has letters:
 *           that is a plain `ui/Input.jsx`.
 * Related:  lib/server-constants.json `one_time_code_digits` ·
 *           scripts/checks/one-owner-per-job.json «otp-field» (fails a new
 *           hand-made copy) · __tests__/OneTimeCodeInput.test.jsx
 */
import Input from "@/components/ui/Input";
import SHARED from "@/lib/server-constants.json";

export const CODE_DIGITS = SHARED.one_time_code_digits;

/** @param {string} text */
export const codeDigits = (text) => text.replace(/\D/g, "").slice(0, CODE_DIGITS);

/**
 * Everything else (`label`, `size`, `id`, `className`…) goes to ui/Input.
 * @param {{ value: string, onChange: (code: string) => void } & Record<string, any>} props
 *   onChange gets the digits, not the event
 */
export default function OneTimeCodeInput({ value, onChange, ...rest }) {
  return (
    <Input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      dir="ltr"
      value={value}
      onChange={(e) => onChange(codeDigits(e.target.value))}
    />
  );
}
