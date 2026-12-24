// @ts-check
"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { SkeletonTable } from "@/components/Skeleton";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import Pressable from "@/components/ui/Pressable";
import FoldCard from "@/components/ui/FoldCard";

export default function AdminCategoryRequestsPage() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(null);

  const STATUS_LABELS = {
    pending: t("category_requests.status.pending"),
    approved: t("category_requests.status.approved"),
    rejected: t("category_requests.status.rejected"),
    merged: t("category_requests.status.merged"),
  };

  const STATUS_COLORS = {
    pending: "bg-warning-100 text-warning-800",
    approved: "bg-green-100 text-green-700",
    rejected: "bg-danger-100 text-danger-800",
    merged: "bg-gold-on-dark/40 text-gold-deep",
  };

  // A failed read is an error with a retry, never the empty line: «nothing
  // here» on a queue nobody could read looks like good news.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    api
      .get("/admin/category-requests")
      .then((r) => setGroups(r.data))
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  if (loadFailed) {
    return (
      <div className="space-y-6" dir="rtl">
        <PageTitle kind="tool">{t("category_requests.title")}</PageTitle>
        <AdminLoadError
          testId="category-requests-load-error"
          message={t("category_requests.load_error")}
          onRetry={() => {
            setLoadFailed(false);
            setLoading(true);
            load();
          }}
        />
      </div>
    );
  }

  const updateStatus = async (requestId, status, adminNotes = null) => {
    setActionLoading(requestId);
    try {
      await api.patch(`/admin/category-requests/${requestId}`, { status, admin_notes: adminNotes });
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          requests: g.requests.map((r) =>
            r.id === requestId ? { ...r, status } : r
          ),
        }))
      );
      showToast.success(t("category_requests.status_updated"));
    } catch {
      showToast.error(t("category_requests.update_error"));
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) return <SkeletonTable rows={4} cols={4} label={t("common.loading_f")} />;

  // Decided rows fold away even when their category still has a request waiting.
  const only = (keep) =>
    groups
      .map((g) => ({ ...g, requests: g.requests.filter(keep) }))
      .filter((g) => g.requests.length > 0);
  const waiting = only((r) => r.status === "pending");
  const decided = only((r) => r.status !== "pending");

  const renderGroup = (group) => (
            <div
              key={group.requested_name}
              className="bg-surface border border-border rounded-md overflow-x-auto"
            >
              <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                <div>
                  <span className="font-semibold text-text">{group.requested_name}</span>
                  <span className="ms-2 bg-primary/10 text-primary text-xs font-bold px-2 py-0.5 rounded-full">
                    {group.requests.length} {group.requests.length === 1 ? t("category_requests.request_one") : t("category_requests.request_many")}
                  </span>
                </div>
                {group.examples.length > 0 && (
                  <p className="text-xs text-fg-muted max-w-xs truncate">
                    {group.examples.join(" · ")}
                  </p>
                )}
              </div>

              {/* MEH-2426: one card per row below md (globals.css .table-stack);
                  the wrapper was overflow-hidden and clipped the actions at 375. */}
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-background text-fg-muted text-xs">
                    <th className="px-5 py-2 text-start font-medium">{t("category_requests.columns.business")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("category_requests.columns.date")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("category_requests.columns.status")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("category_requests.columns.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {group.requests.map((req) => (
                    <tr
                      key={req.id}
                      // Phone: a decided row has one small action, so it sits at
                      // the end of the status line and not in a row of its own.
                      className={`border-t border-border hover:bg-background/50 ${req.status === "pending" ? "" : "max-md:relative"}`}
                    >
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("category_requests.columns.business")}>
                        {/* MEH-3816: the business's name; the short id only when the name is missing. */}
                        {req.producer_name || (req.producer_id ? req.producer_id.slice(0, 8) + "…" : "—")}
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("category_requests.columns.date")}>
                        {formatEventDate(req.created_at, locale, { day: "numeric", month: "numeric", year: "numeric" })}
                      </td>
                      <td
                        className={`px-5 py-3 ${req.status === "pending" ? "" : "max-md:!min-h-touch max-md:!pt-3 max-md:before:!top-3"}`}
                        data-label={t("category_requests.columns.status")}
                      >
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                            STATUS_COLORS[req.status] || "bg-background-alt text-fg-muted"
                          }`}
                        >
                          {STATUS_LABELS[req.status] || req.status}
                        </span>
                      </td>
                      <td
                        className={`px-5 py-3 ${req.status === "pending" ? "" : "max-md:!absolute max-md:!w-auto max-md:end-4 max-md:bottom-3 max-md:!p-0"}`}
                        data-cell="actions"
                      >
                        <div className="flex flex-wrap gap-2">
                          {req.status === "pending" && (
                            <>
                              <Pressable
                                onClick={() => updateStatus(req.id, "approved")}
                                disabled={actionLoading === req.id}
                                className="min-h-touch md:min-h-8 text-xs bg-green-50 text-green-700 border border-green-300 px-2 py-1 rounded-sm hover:bg-green-100 transition disabled:opacity-50"
                              >
                                {t("category_requests.actions.approve")}
                              </Pressable>
                              <Pressable
                                onClick={() => updateStatus(req.id, "rejected")}
                                disabled={actionLoading === req.id}
                                className="min-h-touch md:min-h-8 text-xs bg-danger-50 text-danger-700 border border-danger-200 px-2 py-1 rounded-sm hover:bg-danger-100 transition disabled:opacity-50"
                              >
                                {t("category_requests.actions.reject")}
                              </Pressable>
                              <Pressable
                                onClick={() => updateStatus(req.id, "merged")}
                                disabled={actionLoading === req.id}
                                className="min-h-touch md:min-h-8 text-xs bg-gold-on-dark/30 text-gold-deep border border-gold-on-dark px-2 py-1 rounded-sm hover:bg-gold-on-dark/40 transition disabled:opacity-50"
                              >
                                {t("category_requests.actions.merge")}
                              </Pressable>
                            </>
                          )}
                          {req.status !== "pending" && (
                            <Pressable
                              onClick={() => updateStatus(req.id, "pending")}
                              disabled={actionLoading === req.id}
                              className="inline-flex items-center justify-center min-h-touch min-w-touch md:min-h-8 md:min-w-8 text-xs text-fg-muted hover:text-text transition"
                            >
                              {t("category_requests.actions.reset")}
                            </Pressable>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
  );

  return (
    <div className="space-y-6" dir="rtl">
      <div>
        <PageTitle kind="tool">{t("category_requests.title")}</PageTitle>
        <p className="text-muted text-sm mt-1">
          {t("category_requests.subtitle", { count: waiting.length })}
        </p>
      </div>

      {groups.length === 0 && (
        <div className="bg-surface border border-border rounded-md p-8 text-center text-fg-muted">
          {t("category_requests.empty")}
        </div>
      )}

      <AdminPagedList rows={waiting} className="space-y-6">
        {(shown) => shown.map(renderGroup)}
      </AdminPagedList>

      {decided.length > 0 && (
        <FoldCard
          data-testid="category-requests-decided"
          summary={<h2 className="font-semibold text-text">{t("category_requests.decided", { count: decided.reduce((sum, g) => sum + g.requests.length, 0) })}</h2>}
        >
          <AdminPagedList rows={decided} className="space-y-4">
            {(shown) => shown.map(renderGroup)}
          </AdminPagedList>
        </FoldCard>
      )}
    </div>
  );
}
