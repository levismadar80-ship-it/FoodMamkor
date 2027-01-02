// @ts-check
"use client";

import { surfaceLook } from "@/components/ui/surface-look";
import Dialog from "@/components/ui/Dialog";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { useAdminAction } from "@/lib/use-admin-action";
import AdminLoadError from "@/components/admin/AdminLoadError";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Link from "@/components/ui/Link";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { reportCategoryKey } from "@/lib/report-categories";
import { useAdminList } from "@/lib/use-admin-list";
import { SkeletonList } from "@/components/Skeleton";
import StatePill from "@/components/ui/StatePill";

// MEH-4182: report target kind → the existing he.json key that names it.
const KIND_LABEL_KEYS = {
  recipe: "recipes.card.eyebrow",
  experience: "home.whats_on.type.experience",
  event: "home.whats_on.type.event",
  group_buy: "home.whats_on.type.group_buy",
};

const CONFLICT = 409;

/** The business is already off the site, so there is nothing left to suspend. */
const pageHidden = (r) => Boolean(r.producer_status) && r.producer_status !== "approved";
const isFoodSafety = (/** @type {any} */ report) => report.category === "food_safety";
// Food safety is handled the same day (docs/ADMIN.md), so it leads the queue.
const bySafetyThenCount = (/** @type {any} */ a, /** @type {any} */ b) =>
  Number(b.reports.some(isFoodSafety)) - Number(a.reports.some(isFoodSafety)) || b.report_count - a.report_count;

/**
 * Close every report of a group. One that is closed already (409: another
 * admin, or the first half of a press whose second half failed) is done, not
 * a failure: counted as one, a dismissal that broke half way could never be
 * finished, because each retry met the reports it had closed itself.
 * @param {any[]} reports @param {(report: any) => Promise<unknown>} close
 */
async function closeReports(reports, close) {
  const results = await Promise.allSettled(reports.map(close));
  const failed = results.find((r) => r.status === "rejected" && r.reason?.response?.status !== CONFLICT);
  if (failed) throw /** @type {PromiseRejectedResult} */ (failed).reason;
}

export default function AdminReportsPage() {
  const t = useTranslations("admin");
  // MEH-4182: the kind nouns already exist on the public pages; reuse them.
  const tRoot = useTranslations();
  const locale = useLocale();
  const { run, isBusy } = useAdminAction();
  // MEH-4467: the open reports are a cached read (useAdminList), not a
  // loadReports() that an effect calls.
  const list = useAdminList("/admin/reports");
  const reports = list.rows;
  // MEH-1266: dialog state replaces the in-memory "ignore" and the native
  // window.prompt. dismissTarget = a producer group.
  const [dismissTarget, setDismissTarget] = useState(null);
  // MEH-2096: a failed read shows the error, never "no reports" — a
  // moderation queue that looks handled when it is simply unreadable.
  const loadError = Boolean(list.error);

  // MEH-1266: reload from the server so closed reports actually disappear
  // (the endpoint returns open reports only) — no more optimistic-only removal.
  // MEH-1406: only the producer-reports queue remains on this page.
  const loadReports = list.reload;

  // MEH-3524: hiding the page is the action taken, so its open reports are
  // closed as «resolved» (the route had no caller; they stayed in the queue
  // forever). Only when the page really went to `inactive`: toggle-status flips
  // both ways, and a page that came back live has had no action taken.
  // The page reloads whatever happens after the toggle: a failed resolve must
  // not leave a stale card whose second click would un-pause the business.
  const suspendProducer = (group) =>
    run(`suspend:${group.producer_id}`, async () => {
      try {
        const res = await api.post(`/admin/producers/${group.producer_id}/toggle-status`, undefined, {
          params: { expected_status: "approved" },
        });
        if (res?.data?.status === "inactive") {
          await closeReports(group.reports, (rep) => api.post(`/admin/reports/${rep.id}/resolve`));
          showToast.success(t("reports.suspended_toast"));
        }
      } finally {
        loadReports();
      }
    });

  // MEH-1266: "התעלם" now closes every open report for the producer via the
  // dismiss endpoint (per-producer batch — simpler than a per-report row
  // control, documented in the PR), then reloads so it survives refresh.
  const confirmDismiss = () =>
    run(`dismiss:${dismissTarget.producer_id}`, async () => {
      await closeReports(dismissTarget.reports, (rep) => api.post(`/admin/reports/${rep.id}/dismiss`));
      setDismissTarget(null); // close only on success
      showToast.success(t("reports.dismissed_toast"));
      loadReports();
    });

  return (
    <div className="space-y-6">
      <PageTitle kind="tool">{t("reports.title")}</PageTitle>

      {/* Producer reports */}
      <section>
        <Heading level={2} size={3} className="mb-3">{t("reports.section_open")}</Heading>
        {loadError ? (
          <AdminLoadError onRetry={loadReports} testId="admin-reports-load-error" />
        ) : list.loading ? (
          <SkeletonList count={3} label={t("common.loading")} />
        ) : reports.length === 0 ? (
          <Card as="p" padding="lg" className="text-sm text-fg-muted">
            {t("reports.no_reports")}
          </Card>
        ) : (
          <AdminPagedList rows={reports.slice().sort(bySafetyThenCount)} className="space-y-3">
            {(shown) =>
              shown.map((r) => (
                <div
                  key={r.producer_id}
                  className={`p-5 ${surfaceLook("white", "card", r.auto_flagged ? "danger" : "plain")}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="flex flex-wrap items-center gap-2">
                        <Heading level={3} size={4}>{r.producer_name}</Heading>
                        {r.auto_flagged && (
                          <StatePill tone="error">{t("reports.auto_flag_badge")}</StatePill>
                        )}
                      </div>
                      <p className={`text-sm font-medium ${r.auto_flagged ? "text-danger-600" : "text-fg-muted"}`}>
                        {t("reports.report_count", { count: r.report_count })}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
                      {pageHidden(r) && (
                        <span className="text-xs text-fg-muted" data-testid="report-page-hidden">
                          {t("reports.page_hidden")}
                        </span>
                      )}
                      <ActionRow className="max-sm:grow">
                      {!pageHidden(r) && (
                      <Button
                        onClick={() => suspendProducer(r)}
                        busy={isBusy(`suspend:${r.producer_id}`)}
                        variant="dangerOutlined" size="sm"
                      >
                        {t("reports.actions.suspend")}
                      </Button>
                      )}
                      <Button
                        onClick={() => setDismissTarget(r)}
                        variant="outlined" size="sm"
                      >
                        {t("reports.actions.ignore")}
                      </Button>
                      </ActionRow>
                    </div>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {r.reports.map((rep) => (
                      <li
                        key={rep.id}
                        className={`p-2 text-xs ${surfaceLook(r.auto_flagged ? "danger" : "cream", "field", "none")}`}
                      >
                        {/* MEH-4182: what an item report is about; the link is gone
                            once the item was deleted (the title stays). */}
                        {rep.target_kind && rep.target_kind !== "business" && (
                          <p className="font-medium mb-1" data-testid="report-item">
                            {tRoot(KIND_LABEL_KEYS[rep.target_kind])}:{" "}
                            {rep.target_path ? (
                              <Link href={rep.target_path} className="tap-area">{rep.target_title}</Link>
                            ) : (
                              <>
                                {rep.target_title} <span className="text-fg-muted">({t("reports.item_deleted")})</span>
                              </>
                            )}
                          </p>
                        )}
                        {rep.category && (
                          <p className={`font-medium mb-1 ${isFoodSafety(rep) ? "text-danger-600" : ""}`} data-testid="report-category">
                            {tRoot(reportCategoryKey(rep.category, rep.target_kind))}
                          </p>
                        )}
                        <p>{rep.reason}</p>
                        <p className="text-fg-muted mt-1">
                          {formatEventDate(rep.created_at, locale, { day: "numeric", month: "numeric", year: "numeric" })}
                          {rep.guest && ` · ${t("reports.from_guest")}`}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            }
          </AdminPagedList>
        )}
      </section>

      {/* MEH-1266: dismiss-all confirm dialog (content/page.js precedent) */}
      {dismissTarget && (
        <Dialog
          labelledBy="dismiss-title"
          size="sm"
          dismissible={!isBusy(`dismiss:${dismissTarget.producer_id}`)}
          onClose={() => setDismissTarget(null)}
          className="space-y-4"
        >
            <p id="dismiss-title" className="font-medium text-base">
              {t("reports.actions.dismiss_confirm", { name: dismissTarget.producer_name })}
            </p>
            <ActionRow>
              <Button
                disabled={isBusy(`dismiss:${dismissTarget.producer_id}`)}
                onClick={confirmDismiss}
                variant="danger" size="sm"
              >
                {isBusy(`dismiss:${dismissTarget.producer_id}`)
                  ? t("reports.actions.dismissing")
                  : t("reports.actions.ignore")}
              </Button>
              <Button data-autofocus
                disabled={isBusy(`dismiss:${dismissTarget.producer_id}`)}
                onClick={() => setDismissTarget(null)}
                variant="outlined" size="sm"
              >
                {t("common.cancel")}
              </Button>
            </ActionRow>
        </Dialog>
      )}
    </div>
  );
}
