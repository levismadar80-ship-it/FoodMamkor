"use client";
// @ts-check

/**
 * Module:   components/dashboard/edit/PrivatePickupAddressField
 * Purpose:  The owner writes the full address of an approximate point, for
 *           buyers whose pickup order she confirmed.
 * Does NOT: save (the location form sends it with the rest of the row), fill
 *           itself from the map address, or decide who sees it
 *           (backend product_order_views.private_address).
 * Related:  LocationsEditor.jsx (mounts it under «דיוק», approximate only).
 * History:  MEH-4467 (creation).
 */

import { useTranslations } from "next-intl";
import { Field, TextInput } from "@/components/LocationField";
import FORM_SHARED from "@/lib/server-form-constants.json";

/** @param {{ value: string, onChange: (e: any) => void }} props */
export default function PrivatePickupAddressField({ value, onChange }) {
  const t = useTranslations("settings.locations.form");
  return (
    <Field label={t("private_address_label")} hint={t("private_address_hint")}>
      <TextInput
        value={value}
        onChange={onChange}
        placeholder={t("private_address_placeholder")}
        testid="location-private-address"
        maxLength={FORM_SHARED.field_max.ProducerLocationCreate.private_pickup_address}
      />
    </Field>
  );
}
