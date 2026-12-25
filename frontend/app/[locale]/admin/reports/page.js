// @ts-check
"use client";

import Dialog from "@/components/ui/Dialog";
import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { useAdminAction } from "@/lib/use-admin-action";
import AdminLoadError from "@/components/admin/AdminLoadError";
import Button from "@/components/ui/Button";
import Link from "@/components/ui/Link";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { useAdminList } from "@/lib/use-admin-list";
import { SkeletonList } from "@/components/Skeleton";
import Pressable from "@/components/ui/Pressable";

// MEH-4182: report target kind → the existing he.json key that names it.
const KIND_LABEL_KEYS = {
  recipe: "recipes.card.eyebrow",
  experience: "home.whats_on.type.experience",
  event: "home.whats_on.type.event",
  group_buy: "home.whats_on.type.group_buy",
};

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
          const results = await Promise.allSettled(
            group.reports.map((rep) => api.post(`/admin/reports/${rep.id}/resolve`)),
          );
          const failed = results.find((r) => r.status === "rejected");
          if (failed) throw /** @type {PromiseRejectedResult} */ (failed).reason;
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
      await Promise.all(dismissTarget.reports.map((rep) => api.post(`/admin/reports/${rep.id}/dismiss`)));
      setDismissTarget(null); // close only on success
      loadReports();
    });

  return (
    <div className="space-y-6">
      <PageTitle kind="tool">{t("reports.title")}</PageTitle>

      {/* Producer reports */}
      <section>
        <h2 className="font-semibold text-lg mb-3">{t("reports.section_open")}</h2>
        {loadError ? (
          <AdminLoadError onRetry={loadReports} testId="admin-reports-load-error" />
        ) : list.loading ? (
          <SkeletonList count={3} label={t("common.loading")} />
        ) : reports.length === 0 ? (
          <p className="text-sm text-fg-muted bg-surface border border-border rounded-md p-5">
            {t("reports.no_reports")}
          </p>
        ) : (
          <AdminPagedList rows={reports.slice().sort((a, b) => b.report_count - a.report_count)} className="space-y-3">
            {(shown) =>
              shown.map((r) => (
                <div
                  key={r.producer_id}
                  className={`bg-surface rounded-md p-5 border ${
                    r.auto_flagged ? "border-danger-200" : "border-border"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-24 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold">{r.producer_name}</h3>
                        {r.auto_flagged && (
                          <span className="bg-danger-100 text-danger-700 px-2 py-0.5 rounded-full text-compact font-medium">
                            {t("reports.auto_flag_badge")}
                          </span>
                        )}
                      </div>
                      <p className={`text-sm font-medium ${r.auto_flagged ? "text-danger-600" : "text-fg-muted"}`}>
                        {t("reports.report_count", { count: r.report_count })}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {r.producer_status && r.producer_status !== "approved" ? (
                        <span className="text-xs text-fg-muted self-center" data-testid="report-page-hidden">
                          {t("reports.page_hidden")}
                        </span>
                      ) : (
                      <Pressable
                        onClick={() => suspendProducer(r)}
                        disabled={isBusy(`suspend:${r.producer_id}`)}
                        className="bg-warning-200 text-warning-900 min-h-touch md:min-h-8 px-3 py-1.5 rounded-md text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {t("reports.actions.suspend")}
                      </Pressable>
                      )}
                      <Pressable
                        onClick={() => setDismissTarget(r)}
                        className="bg-surface border border-border min-h-touch md:min-h-8 px-3 py-1.5 rounded-md text-xs"
                      >
                        {t("reports.actions.ignore")}
                      </Pressable>
                    </div>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {r.reports.map((rep) => (
                      <li
                        key={rep.id}
                        className={`rounded-sm p-2 text-xs ${r.auto_flagged ? "bg-danger-50" : "bg-background"}`}
                      >
                        {/* MEH-4182: what an item report is about; the link is gone
                            once the item was deleted (the title stays). */}
                        {rep.target_kind && rep.target_kind !== "business" && (
                          <p className="font-medium mb-1" data-testid="report-item">
                            {tRoot(KIND_LABEL_KEYS[rep.target_kind])}:{" "}
                            {rep.target_path ? (
                              <Link href={rep.target_path}>{rep.target_title}</Link>
                            ) : (
                              <>
                                {rep.target_title} <span className="text-fg-muted">({t("reports.item_deleted")})</span>
                              </>
                            )}
                          </p>
                        )}
                        <p>{rep.reason}</p>
                        <p className="text-fg-muted mt-1">
                          {formatEventDate(rep.created_at, locale, { day: "numeric", month: "numeric", year: "numeric" })}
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
            <div className="flex gap-3 justify-start">
              <Button
                disabled={isBusy(`dismiss:${dismissTarget.producer_id}`)}
                onClick={confirmDismiss}
                variant="danger" size="sm"
              >
                {isBusy(`dismiss:${dismissTarget.producer_id}`)
                  ? t("reports.actions.dismissing")
                  : t("reports.actions.ignore")}
              </Button>
              <Pressable data-autofocus
                disabled={isBusy(`dismiss:${dismissTarget.producer_id}`)}
                onClick={() => setDismissTarget(null)}
                className="min-h-touch md:min-h-8 px-4 py-2 rounded-full text-sm border border-border text-muted hover:bg-background-alt transition disabled:opacity-50"
              >
                {t("common.cancel")}
              </Pressable>
            </div>
        </Dialog>
      )}
    </div>
  );
}
