"use client";
// @ts-check

import { forwardRef, useId } from "react";
import { fieldClasses, FieldShell } from "./field";
import { useScopedAutoComplete } from "./autofill-scope";

/**
 * Textarea — the shared <textarea> (MEH-3136).
 *
 * Module:   Textarea
 * Purpose:  A <textarea> with the same label, error and aria-describedby wiring
 *           and the same look as ui/Input, so a form does not hand-write one.
 * Does NOT: own form state or validation — the caller controls value/onChange
 *           and passes `error` text. Without `label`, pass `aria-label`.
 * Related:  ui/field.jsx (look + shell), ui/Input.jsx.
 * History:  MEH-3136 (creation). MEH-4467: forwardRef, so a caller can focus it (the textarea codemod moved one that does).
 *
 * No resize default: pass `resize-none` or `resize-y` in `className`.
 *
 * `invalid` marks the field (red border + aria-invalid) with no message of its
 * own, for a caller that renders the error itself (same as ui/Input, MEH-3145).
 *
 * `inline` renders the bare <textarea> with no wrapper and no `w-full`, for a
 * control inside a row (the caller sets the width in `className`).
 *
 * @type {import("react").ForwardRefExoticComponent<{
 *   label?: import("react").ReactNode,
 *   helperText?: import("react").ReactNode,
 *   error?: import("react").ReactNode,
 *   size?: "md" | "sm" | "xs",
 *   inline?: boolean,
 *   tone?: "default" | "tinted",
 *   id?: string,
 *   className?: string,
 *   required?: boolean,
 *   [key: string]: any,
 * } & import("react").RefAttributes<HTMLTextAreaElement>>}
 */
const Textarea = forwardRef(function Textarea({
  label,
  helperText,
  error,
  size = "sm",
  inline = false,
  tone = "default",
  invalid: invalidProp = false,
  id,
  className = "",
  required = false,
  rows = 3,
  ...rest
}, ref) {
  const autoId = useId();
  const fieldId = id || autoId;
  const describedById = `${fieldId}-desc`;
  const invalid = invalidProp || !!error;
  const message = error || helperText;
  const hasShell = !inline || !!label || !!message;
  const scopedAutoComplete = useScopedAutoComplete();

  const el = (
    <textarea
      id={fieldId}
      required={required || undefined}
      aria-invalid={invalid || undefined}
      aria-describedby={message ? describedById : undefined}
      className={`${fieldClasses({ size, invalid, block: !inline, tone })} ${className}`.trim()}
      rows={rows}
      ref={ref}
      {...rest}
      autoComplete={rest.autoComplete ?? scopedAutoComplete}
    />
  );

  if (!hasShell) return el;
  return (
    <FieldShell id={fieldId} label={label} required={required} message={message} describedById={describedById} invalid={invalid}>
      {el}
    </FieldShell>
  );
});

export default Textarea;
