"use client";
// @ts-check

/**
 * Module:   components/dashboard/edit/AddressAudienceField
 * Purpose:  One question on a location, who sees its address: everyone, or only
 *           buyers whose pickup order was confirmed.
 * Does NOT: save (the location form sends it with the rest of the row) or decide
 *           what a buyer gets (backend product_order_views.private_address).
 *           No new column: everyone is an exact point; «after confirmation» is
 *           an approximate one with `private_pickup_address`. An approximate
 *           point saved without one shows neither answer picked, and sends
 *           nothing until the owner picks.
 * Related:  LocationsEditor.jsx.
 * History:  MEH-4467 (creation, from PrivatePickupAddressField).
 */

import { useTranslations } from "next-intl";
import PillChoice from "@/components/ui/PillChoice";

/** @typedef {"exact" | "confirmed" | "approximate"} Audience */

/** @param {{ location_precision: string, shares_address: boolean }} form @returns {Audience} */
export function audienceOf(form) {
  if (form.location_precision === "exact") return "exact";
  return form.shares_address ? "confirmed" : "approximate";
}

const HINTS = { exact: "place_hint_exact", confirmed: "place_hint_confirmed", approximate: "place_hint_approximate" };

/**
 * @param {{ value: Audience,
 *   onChange: (next: { location_precision: string, shares_address: boolean }) => void }} props
 */
export default function AddressAudienceField({ value, onChange }) {
  const t = useTranslations("settings.locations.form");
  return (
    <div className="space-y-1.5 text-xs">
      <PillChoice
        label={t("precision_label")}
        value={value}
        options={/** @type {Audience[]} */ (["confirmed", "exact"]).map((v) => ({ value: v, label: t(`precision_${v}`) }))}
        onChange={(next) =>
          onChange({ location_precision: next === "exact" ? "exact" : "approximate", shares_address: next === "confirmed" })
        }
        testId="location-precision"
      />
      <p className="text-fg-muted">{t(HINTS[value])}</p>
    </div>
  );
}
