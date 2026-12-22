// @ts-check
"use client";

/**
 * Purpose: The delivery / pickup / both choice inside the home location dialog.
 */
import { DeliveryIcon, PickupIcon } from "@/lib/fulfillment-icons";
import { useTranslations } from "next-intl";
import PillChoice from "@/components/ui/PillChoice";

/** @typedef {"all"|"delivery"|"pickup"|"both"} Mode */
/** One accessible selector in the dialog. The homepage only displays its value.
 * Sapir 15/12 (MEH-3080): her preview's layout, three equal tiles in one row
 * with the glyph above the words (a truck for delivery, a package for pickup,
 * both on «משלוח או איסוף»). A row of pills wrapped 2 + 1 on a phone.
 * @param {{ value: Mode, onChange: (mode: Mode) => void }} props
 */
export default function HomeFulfillmentChoice({ value, onChange }) {
  const t = useTranslations("home.location");
  const truck = <DeliveryIcon key="truck" size={16} />;
  const box = <PickupIcon key="box" size={16} />;
  const options = [
    { value: "all", label: t("fulfillment_all"), icon: [truck, box] },
    { value: "delivery", label: t("fulfillment_delivery_only"), icon: [truck] },
    { value: "pickup", label: t("fulfillment_pickup_only"), icon: [box] },
  ];
  // Advanced filters can require both services. Preserve that existing
  // value until the user explicitly picks a different option here.
  if (value === "both") options.push({ value: "both", label: [t("fulfillment_delivery"), t("fulfillment_pickup")].join(" + "), icon: [truck, box], wide: true });
  return (
    <PillChoice
      layout="tiles"
      label={t("fulfillment_prompt")}
      value={value}
      options={options}
      onChange={(next) => onChange(/** @type {Mode} */ (next))}
      testId="home-dialog-fulfillment"
    />
  );
}
