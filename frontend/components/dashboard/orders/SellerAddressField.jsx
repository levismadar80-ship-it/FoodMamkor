// @ts-check
"use client";
/**
 * Module:   SellerAddressField
 * Purpose:  «כתובת לפרטי המוכר», beside the business number: the address the
 *           owner chooses to give buyers under «פרטי המוכר» and in the email
 *           after a sale. Optional, and empty until typed.
 * Does NOT: offer or mention the address saved on the shop or a pickup point.
 *           That one may be a home the owner never agreed to show.
 * Related:  components/dashboard/orders/OrderSettingsCard.jsx (the card) ·
 *           components/public/SellerDetails.jsx (where buyers see it) ·
 *           backend app/services/seller_details.py.
 * History:  MEH-4467 (31/12/2026, wording and place approved by Sapir).
 */

import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
import SHARED from "@/lib/server-form-constants.json"; // MEH-4443

/** @param {{ value: string, onChange: (value: string) => void }} props */
export default function SellerAddressField({ value, onChange }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  return (
    <Input
      label={t("seller_address")}
      helperText={t("seller_address_help")}
      autoComplete="off"
      maxLength={SHARED.field_max.ProducerOrderSettingsIn.seller_address}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      data-testid="orders-seller-address"
    />
  );
}
