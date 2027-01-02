// @ts-check
/**
 * Module:   ExcludedTowns
 * Purpose:  «To the whole country, except»: the towns a business does not
 *           deliver to (MEH-1255). The business's own form and the admin's.
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import { useTranslations } from "next-intl";
import CitiesAutocomplete from "@/components/CitiesAutocomplete";

/** @param {{ value: string[], onChange: (towns: string[]) => void }} props */
export default function ExcludedTowns({ value, onChange }) {
  const t = useTranslations("dashboard.producer.delivery");
  return (
    <div>
      <span className="mb-1 block text-sm text-muted">{t("delivery_excluded_label")}</span>
      <p className="mb-1 text-xs text-fg-muted">{t("delivery_excluded_hint")}</p>
      <CitiesAutocomplete value={value} onChange={onChange} showRegionChips />
    </div>
  );
}
