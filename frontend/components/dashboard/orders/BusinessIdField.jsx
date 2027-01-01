// @ts-check
"use client";
/**
 * Module:   BusinessIdField
 * Purpose:  The business number field on the order settings card, with a «?»
 *           that says why the law asks for it and where buyers see it.
 * Does NOT: validate or save the number — OrderSettingsCard does
 *           (businessIdFromInput, saveSettings).
 * Related:  components/dashboard/orders/OrderSettingsCard.jsx (the card) ·
 *           components/public/SellerDetails.jsx (where buyers see it).
 * History:  MEH-4008 (moved out of OrderSettingsCard, «?» added).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Input from "@/components/ui/Input";
import SHARED from "@/lib/server-form-constants.json"; // MEH-4443

// The server's limit (ProducerOrderSettingsIn, MEH-4443): a pasted «51 234 567 8» is never cut short.
const BUSINESS_ID_INPUT_MAX = SHARED.field_max.ProducerOrderSettingsIn.business_id_number;

/** @param {{ value: string, onChange: (value: string) => void, error?: string | null, inputRef?: import("react").Ref<HTMLInputElement> }} props
 *   error: what is wrong with this number, said under the field itself. */
export default function BusinessIdField({ value, onChange, error = null, inputRef }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const tHelp = useTranslations("dashboard.producer.orders.help");
  const id = useId();
  return (
    <div>
      <FieldHelpLabel htmlFor={id} label={t("business_id")} help={tHelp("business_id_number")} testId="order-help-business_id_number" />
      <Input
        id={id}
        ref={inputRef}
        error={error ?? undefined}
        helperText={t("business_id_help")}
        placeholder="123456782"
        inputMode="numeric"
        autoComplete="off"
        dir="ltr"
        maxLength={BUSINESS_ID_INPUT_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid="orders-business-id"
      />
    </div>
  );
}
