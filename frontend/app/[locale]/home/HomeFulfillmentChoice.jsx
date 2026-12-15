// @ts-check
"use client";

import { Package, Truck } from "@phosphor-icons/react";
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
  // MEH-3080 (Sapir 15/12, from her preview): a truck for delivery and a
  // package for pickup, both on «משלוח או איסוף».
  const truck = <Truck key="truck" size={16} />;
  const pkg = <Package key="package" size={16} />;
  /** @type {Array<{value: Mode, label: string, icon: import("react").ReactNode}>} */
  const options = [
    { value: "all", label: t("fulfillment_all"), icon: [truck, pkg] },
    { value: "delivery", label: t("fulfillment_delivery_only"), icon: truck },
    { value: "pickup", label: t("fulfillment_pickup_only"), icon: pkg },
  ];
  // Advanced filters can require both services. Preserve that existing
  // value until the user explicitly picks a different option here.
  if (value === "both") options.push({ value: "both", label: [t("fulfillment_delivery"), t("fulfillment_pickup")].join(" + "), icon: [truck, pkg] });
  return (
    <div className="min-w-0">
      <PillChoice label={t("fulfillment_prompt")} value={value} options={options}
        onChange={(mode) => onChange(/** @type {Mode} */ (mode))} testId="home-dialog-fulfillment" />
    </div>
  );
}
