// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle, HourglassSimple } from "@phosphor-icons/react";
import { detailToMessage } from "@/lib/errors";
import { QUEUES, queueCount } from "./queues";
import { useAdminDashboard } from "./dashboard-data";
import { SkeletonTiles } from "@/components/Skeleton";
import AdminLicenceExpiry from "@/components/admin/AdminLicenceExpiry";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

/**
 * /admin — «מה מחכה לטיפול» (MEH-2359).
 *
 * Purpose:  The admin's job before launch is ONE thing — approving businesses
 *           (Sapir, 26/10). The home page therefore shows only what needs a
 *           decision: the pending businesses, then every secondary queue that
 *           has items. Nothing else: the stat cards, both charts, DAU, top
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
 *           consumer); reads `stats` + `pending_producers`, the preview list
 *           the endpoint already ships.
 *           MEH-3524: plus GET /admin/license-expiry-reminders, through
 *           components/admin/AdminLicenceExpiry.jsx — licences that run out
 *           within 30 days need the admin to act, so they belong here.
 * Does NOT: fetch anything else, decide approvals (that is the table on
 *           /admin/producers), or list queues the sidebar does not — both
 *           read admin/queues.js.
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
      <div className="space-y-6 max-w-3xl">
        {header}
        {error ? (
          <AdminLoadError message={error} onRetry={retry} testId="admin-home-load-error" />
        ) : (
          <SkeletonTiles count={4} label={t("common.loading")} />
        )}
      </div>
    );
  }

  const stats = data.stats || {};
  // A non-number count is unknown, not zero (MEH-2096): the panel then says
  // the count could not be read instead of «אין עסקים ממתינים».
  const pendingCount = typeof stats.pending_producers === "number" ? stats.pending_producers : null;
  const pending = data.pending_producers || [];
  // Secondary queues with something in them. `queueCount` returns null when a
  // key is missing (a stats payload without the MEH-2359 keys — a frontend
  // deployed ahead of its backend). A null is "unknown", never "empty": the
  // rows below list only known-busy queues, and the all-clear line renders
  // only when EVERY count is known (MEH-2096 — an unknown state must not read
  // as a verified-empty one). Whenever any count is unknown the block says so
  // in one line, under the known-busy rows if there are any. The sidebar
  // stays the fail-visible surface for navigation.
  const counted = QUEUES.map((q) => ({ ...q, count: queueCount(stats, q) }));
  const busyQueues = counted.filter((q) => q.count !== null && q.count > 0);
  const countsUnknown = counted.some((q) => q.count === null);

  return (
    <div className="space-y-6 max-w-3xl">
      {header}

      {/* 1. Pending businesses — the job. 0 / 1 / many share one frame; the
          count is in the heading so the empty state is explicit, not blank. */}
      <section
        data-testid="admin-home-pending"
        className={`bg-surface border rounded-lg p-5 ${
          pendingCount > 0 ? "border-warning-300" : "border-border"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between mb-3 gap-x-3 gap-y-1">
          <Heading level={2} size={4} className="flex items-center gap-2">
            <HourglassSimple
              size={20}
              aria-hidden="true"
              className={pendingCount > 0 ? "text-warning-700" : "text-muted"}
            />
            {t("dashboard.pending_panel.heading")}
            {pendingCount > 0 && (
              <span className="bg-warning-200 text-warning-900 text-compact font-bold px-2 py-0.5 rounded-full leading-none">
                {pendingCount}
              </span>
            )}
          </Heading>
          <Link href="/admin/producers?status=pending" className="tap-area text-primary text-sm hover:underline whitespace-nowrap">
            {t("dashboard.pending_panel.view_all")}
          </Link>
        </div>
        {pending.length === 0 && pendingCount === null ? (
          <p className="text-sm text-muted" data-testid="admin-home-pending-unknown">
            {t("common.error_loading")}
          </p>
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted">{t("dashboard.pending_panel.empty")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {pending.map((p) => (
              // MEH-4467: the whole row opens the business, not only «בדיקה» at its end
              // (docs/DESIGN.md «A row that opens something opens from anywhere on it»).
              // The line between rows stays on the <li>; the rounded hover sits inside it.
              <li key={p.id}>
                <div className="relative -mx-2 flex items-center justify-between gap-3 rounded-md px-2 text-sm py-2.5 transition-colors duration-fast hover:bg-background">
                  <div className="min-w-0">
                    <p className="font-medium break-words own-direction">{p.name}</p>
                    <p className="text-xs text-muted">{p.city || "—"}</p>
                  </div>
                  <Link
                    href={`/admin/producers/${p.id}/edit`}
                    className="text-sm text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current whitespace-nowrap focus:outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary"
                  >
                    {t("dashboard.pending_panel.check")}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
        {pendingCount !== null && pendingCount > pending.length && (
          <p className="text-xs text-muted mt-3">
            {t("dashboard.pending_panel.more", { count: pendingCount - pending.length })}
          </p>
        )}
      </section>

      {/* 2. Every other queue — one row per non-empty queue; none → one line. */}
      <Card as="section" padding="lg" data-testid="admin-home-queues">
        <Heading level={2} size={4} className="mb-3">{t("dashboard.queues.heading")}</Heading>
        {busyQueues.length === 0 && !countsUnknown ? (
          <p className="text-sm text-muted flex items-center gap-2">
            <CheckCircle size={18} weight="fill" aria-hidden="true" className="text-primary" />
            {t("dashboard.queues.all_clear")}
          </p>
        ) : busyQueues.length > 0 && (
          <ul className="divide-y divide-border">
            {busyQueues.map((q) => (
              <li key={q.href}>
                <Link
                  href={q.href}
                  className="flex items-center justify-between gap-3 min-h-touch md:min-h-0 text-sm py-2.5 hover:text-primary transition"
                >
                  <span className="flex items-center gap-2">
                    <q.Icon size={18} aria-hidden="true" className="text-primary" />
                    {t(`layout.nav.${q.key}`)}
                  </span>
                  <span className="bg-warning-200 text-warning-900 text-compact font-bold px-2 py-0.5 rounded-full leading-none">
                    {q.count}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {countsUnknown && (
          <p className={`text-sm text-muted ${busyQueues.length > 0 ? "mt-3" : ""}`} data-testid="admin-home-queues-unknown">
            {t("common.error_loading")}
          </p>
        )}
      </Card>

      {/* 3. MEH-3524: licences about to lapse. Nothing when there are none. */}
      <AdminLicenceExpiry />

      <p className="text-xs text-muted">
        <Link href="/admin/analytics" className="tap-area hover:underline">
          {t("dashboard.analytics_link")}
        </Link>
      </p>
    </div>
  );
}
