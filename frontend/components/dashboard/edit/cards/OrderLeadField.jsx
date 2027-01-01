// @ts-check
"use client";

/**
 * Module:   OrderLeadField
 * Purpose:  «כמה זמן מראש צריך להזמין מכם?» in the delivery card (MEH-4145):
 *           the days ahead the business page states, whatever channel the
 *           order comes through (WhatsApp, phone, the site). A business that
 *           takes site orders sets it on the orders page; here it is read, with
 *           the way there.
 * Does NOT: save (DeliveryCard sends order_lead_days), or set one product's
 *           days (components/dashboard/orders/LeadDaysField.jsx, whose steps
 *           and words it reads). The server keeps the site-order notice equal
 *           (backend/app/services/product_lead_days.py).
 * Related:  ProducerHeader.jsx (the line customers read).
 * History:  MEH-4145 (creation); Refs MEH-4821 (one place to set it).
 */

import { useTranslations } from "next-intl";
import Select from "@/components/ui/Select";
import SHARED from "@/lib/server-constants.json";
import { Link } from "@/i18n/navigation";
import { choicesWith } from "@/components/dashboard/orders/LeadDaysField";

const DAY_HOURS = 24;

/** The notice as the orders page has it. The page's days win only past the
 * longest notice site orders can ask for (14 days beside a week).
 * @param {{ days: number | string, hours: number }} props */
function LeadFromOrders({ days, hours }) {
  const t = useTranslations("dashboard.producer.delivery");
  const tOrders = useTranslations("dashboard.producer.orders");
  const longer = Number(days) * DAY_HOURS > SHARED.order_max_lead_hours;
  return (
    <div className="text-sm" data-testid="delivery-order-lead-set">
      <p className="font-medium text-text">{t("order_lead_label")}</p>
      <p className="text-text">
        {longer ? tOrders("products.lead_option", { n: Number(days) }) : tOrders("settings.lead_hours", { hours })}{" "}
        <Link href="/producer/dashboard/orders#order-settings" className="inline-flex min-h-touch items-center font-medium text-primary text-link">
          {t("order_lead_change")}
        </Link>
      </p>
    </div>
  );
}

/**
 * @param {{ value: number | string, onChange: (days: number | "") => void, orderHours?: number, disabled?: boolean }} props
 *   orderHours: the notice of site orders, when the business takes them.
 */
export default function OrderLeadField({ value, onChange, orderHours, disabled = false }) {
  const t = useTranslations("dashboard.producer.delivery");
  const tDays = useTranslations("dashboard.producer.orders.products");
  if (orderHours !== undefined) return <LeadFromOrders days={value} hours={orderHours} />;
  return (
    <Select
      disabled={disabled}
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
