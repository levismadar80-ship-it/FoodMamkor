// @ts-check
"use client";
/**
 * Module:   OrderHoursDays
 * Purpose:  Delivery days beside the order hours, in the shop editor: a zone
 *           with order hours of its own shows their days (they are the zone's
 *           days, backend/app/services/delivery_zones.py), and a day chosen on
 *           the page that no order hour covers is named, because nobody can
 *           order for it on the site.
 * Does NOT: change a day or an hour; it links to the hours.
 * Related:  DeliveryCard.jsx, DeliveryZonesEditor.jsx, PickupScheduleField.jsx
 *           (the same pointer for a pickup point) · lib/order-delivery-terms.js.
 * History:  Refs MEH-4467 (creation).
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { daysWithNoHours } from "@/lib/order-delivery-terms";

/** @param {{ href?: string }} props  href: the hours on the admin's page (an anchor there) */
function HoursLink({ href }) {
  const t = useTranslations("settings.locations.form");
  if (href) return <a href={href} className="font-medium text-primary text-link">{t("pickup_days_from_orders_link")}</a>;
  return (
    <Link href="/producer/dashboard/orders#order-windows" className="font-medium text-primary text-link">
      {t("pickup_days_from_orders_link")}
    </Link>
  );
}

/** Where the days come from, above the cities. @param {{ href?: string }} props */
export function DaysFromOrders({ href }) {
  const t = useTranslations("dashboard.producer.delivery");
  return (
    <p className="mb-2 text-sm text-fg-muted" data-testid="delivery-days-from-orders">
      {t("days_from_orders")} <HoursLink href={href} />
    </p>
  );
}

/** @param {{ days: string[], testid: string, href?: string }} props */
export function ZoneHourDays({ days, testid, href }) {
  const t = useTranslations("dashboard.producer.delivery");
  return (
    <p className="text-sm text-fg-muted" data-testid={testid}>
      {t("zone_days_from_orders", { days: days.join(", ") })} <HoursLink href={href} />
    </p>
  );
}

/** @param {{ form: any, hours: ReturnType<typeof import("@/lib/order-delivery-terms").deliveryHourDays>, href?: string }} props */
export default function OrderHoursDays({ form, hours, href }) {
  const t = useTranslations("dashboard.producer.delivery");
  const missing = daysWithNoHours(form, hours);
  if (missing.length === 0) return null;
  return (
    <p className="text-sm text-text" role="status" data-testid="delivery-days-no-hours">
      {t("days_no_hours", { count: missing.length, days: missing.join(", ") })} <HoursLink href={href} />
    </p>
  );
}
