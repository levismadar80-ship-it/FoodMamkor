// @ts-check
"use client";
/**
 * Module:   RequiredNote
 * Purpose:  Says once, at the top of a form, what the red star on a field
 *           means. Every form with more than one field and a star draws it.
 * Does NOT: draw the star (ui/field.jsx, ui/Input) or mark a field required.
 *           A form with a single field gets no line.
 * Related:  __tests__/RequiredNote.test.jsx lists the forms left without it.
 * History:  Refs MEH-4467 (26/12/2026)
 */
import { useTranslations } from "next-intl";

/** @param {{ className?: string }} props */
export default function RequiredNote({ className = "" }) {
  // The full key, so the root ships this one string and not the whole namespace.
  const t = useTranslations();
  // A screen reader hears «required» on each field already.
  return (
    <p aria-hidden="true" data-testid="required-note" className={`text-xs text-fg-muted ${className}`}>
      <span className="text-error">*</span> {t("common.required_note")}
    </p>
  );
}
