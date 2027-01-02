// @ts-check
"use client";
/**
 * Module:   WaitingOrdersCount
 * Purpose:  Beside «ללוח הבקרה» on the shopper's site: how many orders wait for
 *           the owner's answer, so browsing does not hide a new one. Nothing at 0.
 * Used by:  components/Header.jsx (the switch, from xl) and
 *           components/AccountSheet.jsx (the dashboard row on a phone).
 * History:  MEH-4821 (creation)
 */
import { useTranslations } from "next-intl";
import { useOrdersTab } from "@/lib/use-orders-tab";

export default function WaitingOrdersCount() {
  const t = useTranslations("nav");
  const { pending } = useOrdersTab({ enabled: true, refreshKey: "site" });
  if (pending < 1) return null;
  return (
    <span data-testid="header-waiting-orders" className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-white">
      <span aria-hidden="true">{pending > 99 ? "99+" : pending}</span>
      <span className="sr-only">{t("orders_waiting", { count: pending })}</span>
    </span>
  );
}
