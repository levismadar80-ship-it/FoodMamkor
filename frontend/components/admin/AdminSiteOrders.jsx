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
import Heading from "@/components/ui/Heading";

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
    <div className="bg-surface border border-border rounded-md p-5" data-testid="admin-site-orders">
      <Heading level={2} size={4} variant="sans">{t("site_orders_title")}</Heading>
      <p className="text-xs text-muted mt-1 mb-3">{t("site_orders_hint")}</p>
      {total === 0 ? (
        <p className="text-sm text-muted">{t("site_orders_empty")}</p>
      ) : (
        <>
          <p className="text-sm mb-3">{t("site_orders_total", { count: total, businesses: orders.businesses || 0 })}</p>
          <ul className="space-y-1.5 text-sm">
            {rows.map(({ key, count }) => (
              <li key={key} className="flex justify-between gap-3 border-b border-border pb-1.5">
                <span>{t(key)}</span>
                <span className="text-muted shrink-0">{count}</span>
              </li>
            ))}
          </ul>
          {(orders.via_ai || 0) > 0 && (
            <p className="text-xs text-muted mt-3">{t("site_orders_via_ai", { count: orders.via_ai })}</p>
          )}
        </>
      )}
    </div>
  );
}
