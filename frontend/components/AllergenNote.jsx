// @ts-check
"use client";

/**
 * Purpose: The lines that go with every allergen choice: that one product is free of it, not the
 *          whole business (Sapir 28/12); what the answer rests on, and to check with the business.
 *          In «סינון» and under the applied filters («התאמה אישית» draws its own).
 */
import { useTranslations } from "next-intl";

/** @param {{ id?: string, className?: string }} props */
export default function AllergenNote({ id, className = "" }) {
  const t = useTranslations("filters.sheet");
  return <p id={id} data-testid="allergen-note" className={`m-0 text-xs text-fg-muted ${className}`.trim()}>{t("allergen_note")}</p>;
}
