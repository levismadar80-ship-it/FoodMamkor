// @ts-check
"use client";

import { useTranslations } from "next-intl";
import PillChoice from "@/components/ui/PillChoice";

/** @typedef {"all"|"delivery"|"pickup"|"both"} Mode */
/** One accessible selector in the dialog. The homepage only displays its value.
 * The shared radio pattern (ui/PillChoice, as the order sheet's pickup or
 * delivery choice): one tab stop, arrow keys move and pick.
 * @param {{ value: Mode, onChange: (mode: Mode) => void }} props
 */
export default function HomeFulfillmentChoice({ value, onChange }) {
  const t = useTranslations("home.location");
  /** @type {Array<{value: Mode, label: string}>} */
  const options = [
    { value: "all", label: t("fulfillment_all") },
    { value: "delivery", label: t("fulfillment_delivery_only") },
    { value: "pickup", label: t("fulfillment_pickup_only") },
  ];
  // Advanced filters can require both services. Preserve that existing
  // value until the user explicitly picks a different option here.
  if (value === "both") options.push({ value: "both", label: [t("fulfillment_delivery"), t("fulfillment_pickup")].join(" + ") });
  return (
    <div className="min-w-0">
      <PillChoice label={t("fulfillment_prompt")} value={value} options={options}
        onChange={(mode) => onChange(/** @type {Mode} */ (mode))} testId="home-dialog-fulfillment" />
    </div>
  );
}
