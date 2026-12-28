// @ts-check
"use client";

/**
 * Purpose: The line that goes with every allergen choice: what the answer rests on, and to check with the
 *          business. In «סינון» and under the applied filters («התאמה אישית» draws its own).
 */
import { useTranslations } from "next-intl";

/** @param {{ id?: string, className?: string }} props */
export default function AllergenNote({ id, className = "" }) {
  const t = useTranslations("producers.personal_match");
  return <p id={id} data-testid="allergen-note" className={`m-0 text-xs text-fg-muted ${className}`.trim()}>{t("allergen_note")}</p>;
}
