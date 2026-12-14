// @ts-check
"use client";

import { CaretDown } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

/** The intro label explains the choice; the options say exactly what is included.
 * @param {{ value: string, onChange: (mode: "all"|"delivery"|"pickup"|"both") => void, testId?: string }} props
 */
export default function HomeFulfillmentChoice({ value, onChange, testId = "home-entry-fulfillment" }) {
  const t = useTranslations("home.location");
  const label = value === "delivery" ? t("fulfillment_delivery")
    : value === "pickup" ? t("fulfillment_pickup") : t("fulfillment_prompt");
  return (
    <label className="relative inline-flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-primary focus-within:ring-2 focus-within:ring-primary">
      <span aria-hidden="true" data-testid={`${testId}-label`}>{label}</span>
      <CaretDown size={12} aria-hidden="true" />
      <select aria-label={t("fulfillment_mode")} data-testid={testId} value={value}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        onChange={e => onChange(/** @type {"all"|"delivery"|"pickup"|"both"} */ (e.target.value))}>
        <option value="all">{t("fulfillment_all")}</option>
        <option value="delivery">{t("fulfillment_delivery_only")}</option>
        <option value="pickup">{t("fulfillment_pickup_only")}</option>
        {value === "both" && <option value="both">{t("fulfillment_both")}</option>}
      </select>
    </label>
  );
}
