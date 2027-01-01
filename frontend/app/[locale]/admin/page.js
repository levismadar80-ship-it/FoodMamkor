// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { detailToMessage } from "@/lib/errors";
import ApprovalsStart from "./ApprovalsStart";
import { useAdminDashboard } from "./dashboard-data";
import { SkeletonTiles } from "@/components/Skeleton";
import AdminLicenceExpiry from "@/components/admin/AdminLicenceExpiry";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";

// On a phone the layout's way back to the site sits right under the page: with a
// height of its own the page does not push it down when the list arrives.
const HOME = "space-y-6 max-w-3xl min-h-screen md:min-h-0";

/**
 * /admin — «מה מחכה לטיפול» (MEH-2359).
 *
 * Purpose:  The home page shows only what needs a decision (Sapir, 26/10), and
 *           since 30/12/2026 one button, «להתחיל», opens all of it one item at
 *           a time (ApprovalsStart.jsx). Nothing else: the stat cards, both charts, DAU, top
 *           cities, the activity feed and the server-health panel that used
 *           to live here are either on /admin/analytics already (monthly
 *           growth, top cities, map) or were per-process noise (server health
 *           "resets on every deploy", by its own footnote). Pattern: a CMS
 *           dashboard is a statement of priorities — editors arrive with a
 *           task, so the login screen is where "needs attention" belongs
 *           (Four Kitchens; Django Monitor's pending-counts summary; Shopify
 *           Home).
 * Touches:  GET /admin/dashboard via the layout's shared fetch
 *           (admin/dashboard-data.js, MEH-2399 — one request, not one per
 *           consumer); reads `stats`. GET /admin/approvals in ApprovalsStart.
 *           MEH-3524: plus GET /admin/license-expiry-reminders, through
 *           components/admin/AdminLicenceExpiry.jsx — licences that run out
 *           within 30 days need the admin to act, so they belong here.
 * Does NOT: decide anything (that is /admin/approvals, or a queue's own page).
 */
export default function AdminHome() {
  const t = useTranslations("admin");
  const { data, loadError, errorDetail, retry } = useAdminDashboard();
  const error = loadError ? detailToMessage(errorDetail) || t("common.error_loading") : "";

  // One header for every state: a page that is loading or failed still says
  // which page it is, and the title does not jump in with the data (MEH-4467).
  const header = (
    <div>
      <PageTitle kind="tool">{t("dashboard.title")}</PageTitle>
      <p className="text-muted text-sm mt-1">{t("dashboard.subtitle")}</p>
    </div>
  );
  if (error || !data) {
    return (
      <div className={HOME}>
        {header}
        {error ? (
          <AdminLoadError message={error} onRetry={retry} testId="admin-home-load-error" />
        ) : (
          <SkeletonTiles count={4} label={t("common.loading")} />
        )}
      </div>
    );
  }

  return (
    <div className={HOME}>
      {header}

      {/* 1 + 2. What waits for a decision, and what waits of each kind. */}
      <ApprovalsStart stats={data.stats || {}}>
        {/* 3. MEH-3524: licences about to lapse. Nothing when there are none. */}
        <AdminLicenceExpiry />

        <p className="text-xs text-muted">
          <Link href="/admin/analytics" className="tap-area hover:underline">
            {t("dashboard.analytics_link")}
          </Link>
        </p>
      </ApprovalsStart>
    </div>
  );
}
