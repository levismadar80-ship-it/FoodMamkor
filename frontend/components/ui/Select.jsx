"use client";
// @ts-check

import { useId } from "react";
import { fieldClasses, FieldShell } from "./field";

/**
 * Select — the shared <select> (MEH-3136).
 *
 * Module:   Select
 * Purpose:  A <select> with the same label, error and aria-describedby wiring
 *           and the same look as ui/Input, so a form does not hand-write one.
 * Does NOT: own form state or validation — the caller controls value/onChange
 *           and passes `error` text. Without `label`, pass `aria-label`.
 * Related:  ui/field.jsx (look + shell), ui/Input.jsx.
 * History:  MEH-3136 (creation).
 *
 * The arrow is the site's own (`.select-caret`, app/globals.css), not the
 * browser's; the end padding keeps the text off it.
 *
 * `inline` renders the bare <select> with no wrapper and no `w-full`, for a
 * control inside a row (the caller sets the width in `className`).
 *
 * @param {{
 *   label?: import("react").ReactNode,
 *   helperText?: import("react").ReactNode,
 *   error?: import("react").ReactNode,
 *   size?: "md" | "sm" | "xs",
 *   inline?: boolean,
 *   tone?: "default" | "tinted",
 *   id?: string,
 *   className?: string,
 *   required?: boolean,
 *   children?: import("react").ReactNode,
 *   [key: string]: any,
 * }} props
 */
export default function Select({
  label,
  helperText,
  error,
  size = "sm",
  inline = false,
  tone = "default",
  id,
  className = "",
  required = false,
  children,
  ...rest
}) {
  const autoId = useId();
  const fieldId = id || autoId;
  const describedById = `${fieldId}-desc`;
  const invalid = !!error;
  const message = error || helperText;
  const hasShell = !inline || !!label || !!message;

  const el = (
    <select
      id={fieldId}
      required={required || undefined}
      aria-invalid={invalid || undefined}
      aria-describedby={message ? describedById : undefined}
      className={`${fieldClasses({ size, invalid, block: !inline, tone })} ${size === "xs" ? "select-caret select-caret-xs pe-7" : "select-caret pe-8"} ${className}`.trim()}
      {...rest}
    >
      {children}
    </select>
  );

  if (!hasShell) return el;
  return (
    <FieldShell id={fieldId} label={label} required={required} message={message} describedById={describedById} invalid={invalid}>
      {el}
    </FieldShell>
  );
}
