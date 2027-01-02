// @ts-check
"use client";
/**
 * Module:   WaitingOrdersCount
 * Purpose:  Beside "ניהול העסק" on the shopper's site: how many orders wait for
 *           the owner's answer, so browsing does not hide a new one. Nothing at 0.
 * Used by:  components/Header.jsx (the switch, from xl; the avatar and its menu below it); on a phone
 *           components/BottomNav.jsx (the account tab) and AccountSheet.jsx.
 * History:  MEH-4821 (creation)
 */
import { useTranslations } from "next-intl";
import { useOrdersTab } from "@/lib/use-orders-tab";

/** @param {{ staff?: boolean }} props `staff`: someone the business invited, who may read only the count */
export default function WaitingOrdersCount({ staff = false }) {
  const t = useTranslations("nav");
  const { pending } = useOrdersTab({ enabled: true, refreshKey: "site", staff });
  if (pending < 1) return null;
  return (
    <span data-testid="header-waiting-orders" className="inline-flex h-5 min-w-5 items-center justify-center rounded-full ring-2 ring-surface-card bg-primary px-1.5 text-xs font-semibold text-white">
      <span aria-hidden="true">{pending > 99 ? "99+" : pending}</span>
      <span className="sr-only">{t("orders_waiting", { count: pending })}</span>
    </span>
  );
}
