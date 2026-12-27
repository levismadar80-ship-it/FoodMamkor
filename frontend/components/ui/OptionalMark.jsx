// @ts-check
"use client";
/**
 * Module:   OptionalMark
 * Purpose:  «(לא חובה)» after the label of a field that may be left empty, in
 *           a form that marks its required fields with a star.
 * Does NOT: draw the star (ui/field.jsx) or the line that explains it
 *           (ui/RequiredNote.jsx).
 * Related:  __tests__/OptionalFields.test.js (every such field is one or the other).
 * History:  Refs MEH-4467 (26/12/2026)
 */
import { useTranslations } from "next-intl";

export default function OptionalMark() {
  // The full key, so the root ships this one string and not the whole namespace.
  const t = useTranslations();
  return <span className="text-fg-muted font-normal">{t("common.optional_suffix")}</span>;
}
