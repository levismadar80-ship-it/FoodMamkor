// @ts-check
"use client";

/**
 * Purpose: The lines that go with every allergen choice: that such products are in the catalog, not that the
 *          whole business is free of it; what the answer rests on, and to check with the business.
 *          In «סינון» and under the applied filters («התאמה אישית» draws its own).
 */
import { useTranslations } from "next-intl";

/** @param {{ id?: string, className?: string }} props */
export default function AllergenNote({ id, className = "" }) {
  const t = useTranslations();
  return <p id={id} data-testid="allergen-note" className={`m-0 text-xs text-fg-muted ${className}`.trim()}>{t("filters.sheet.diet_scope")}. {t("producers.personal_match.allergen_note")}</p>;
}
