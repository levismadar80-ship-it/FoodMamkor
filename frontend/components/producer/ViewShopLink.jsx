// @ts-check
"use client";
/**
 * Module:   ViewShopLink
 * Purpose:  «צפייה בחנות»: from the owner's dashboard to her own page. Nothing
 *           for an organizer (her page is /organizers/<slug>) or without a page.
 * Used by:  the dashboard's tab row below xl, and the home's title from xl.
 * History:  MEH-1357, MEH-2460, MEH-2916; its own file since MEH-4821.
 */
import { Eye } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

/**
 * @param {{ user: { producer_id?: string | null, producer_kind?: string, producer_status?: string }, className: string, testId?: string }} props
 */
export default function ViewShopLink({ user, className, testId = "dashboard-view-page" }) {
  const t = useTranslations("dashboard.producer.nav");
  if (!user.producer_id || user.producer_kind === "organizer") return null;
  return (
    <Link
      href={user.producer_status === "approved" ? `/producer/${user.producer_id}` : "/producer/dashboard/preview"}
      aria-label={t("view_page")}
      data-testid={testId}
      className={className}
    >
      <Eye size={18} aria-hidden="true" />
      <span data-testid={`${testId}-label`}>{t("view_page")}</span>
    </Link>
  );
}
