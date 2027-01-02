// @ts-check
/**
 * Module:   AdminSiteOrders
 * Purpose:  The admin analytics card «הזמנות דרך האתר»: how many orders
 *           customers sent to live businesses through the site in the last
 *           30 days, and where they stand now (handed, still open, not done).
 *           Answers «האם היו הזמנות אמיתיות דרך האתר?».
 * Does NOT: fetch or count. The numbers come from `GET /admin/analytics`
 *           (`site_orders`, backend/app/services/admin_dashboard.py), read by
 *           the page.
 * History:  20/12/2026, refs MEH-2109 (creation).
 */
"use client";

import { useTranslations } from "next-intl";
import AdminCountList from "@/components/admin/AdminCountList";

/**
 * @param {{ orders?: { total?: number, businesses?: number, handed?: number, open?: number, not_done?: number, via_ai?: number } }} props
 */
export default function AdminSiteOrders({ orders = {} }) {
  const t = useTranslations("admin.analytics");
  const total = orders.total || 0;
  /** @type {{ key: string, count: number }[]} */
  const rows = [
    { key: "site_orders_handed", count: orders.handed || 0 },
    { key: "site_orders_open", count: orders.open || 0 },
    { key: "site_orders_not_done", count: orders.not_done || 0 },
  ];
  return (
    <AdminCountList testId="admin-site-orders" title={t("site_orders_title")} hint={t("site_orders_hint")} empty={total === 0 ? t("site_orders_empty") : null}
      total={t("site_orders_total", { count: total, businesses: orders.businesses || 0 })}
      rows={rows.map(({ key, count }) => ({ key, name: t(key), count }))}
      note={(orders.via_ai || 0) > 0 ? t("site_orders_via_ai", { count: orders.via_ai }) : null} />
  );
}
