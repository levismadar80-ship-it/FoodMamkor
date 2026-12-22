// @ts-check
"use client";

/**
 * Module:   OrderLeadField
 * Purpose:  «כמה זמן מראש צריך להזמין מכם?» in the delivery card (MEH-4145):
 *           the days ahead the business page states, whatever channel the
 *           order comes through (WhatsApp, phone, the site).
 * Does NOT: save (DeliveryCard sends order_lead_days), or set one product's
 *           days (components/dashboard/orders/LeadDaysField.jsx, whose steps
 *           and words it reads). The server keeps the site-order notice equal
 *           (backend/app/services/product_lead_days.py).
 * Related:  ProducerHeader.jsx (the line customers read).
 * History:  MEH-4145 (creation).
 */

import { useTranslations } from "next-intl";
import Select from "@/components/ui/Select";
import { choicesWith } from "@/components/dashboard/orders/LeadDaysField";

/**
 * @param {{ value: number | string, onChange: (days: number | "") => void }} props
 */
export default function OrderLeadField({ value, onChange }) {
  const t = useTranslations("dashboard.producer.delivery");
  const tDays = useTranslations("dashboard.producer.orders.products");
  return (
    <Select
      label={t("order_lead_label")}
      helperText={t("order_lead_hint")}
      value={String(value)}
      onChange={(/** @type {any} */ e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
      data-testid="delivery-order-lead"
    >
      <option value="">{t("order_lead_none")}</option>
      {choicesWith(value === "" ? null : Number(value)).map((n) => (
        <option key={n} value={String(n)}>{tDays("lead_option", { n })}</option>
      ))}
    </Select>
  );
}
