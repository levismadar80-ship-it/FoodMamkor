// @ts-check
"use client";

/**
 * Module:   admin/name-change-requests/page
 * Purpose:  Admin moderation queue for business-name change requests — old
 *           name and requested name side by side, approve or reject, with an
 *           optional reason that the business reads in the email (MEH-4467).
 * Touches:  GET /admin/name-change-requests?status=pending (read);
 *           PATCH /admin/name-change-requests/{id} (write: moves
 *           producers.name on approve). A name the AI approved never waits
 *           here (MEH-1872, 30/12/2026).
 * Does NOT: edit the name directly, or expose any other producer field. The
 *           owner-facing filing form is BusinessNameCard in
 *           producer/dashboard/edit/cards.jsx.
 * Related:  app/[locale]/admin/category-requests/page.js (the queue idiom this
 *           mirrors — same status chips, same optimistic-update shape);
 *           backend/app/routers/producer_name_requests.py (the four endpoints).
 * History:  MEH-1872 — backend + schema shipped in PR #2745 with no UI; this is
 *           the missing §3 ("האדמינית רואה את הבקשה בתור").
 *
 * Auth: admin-role guard via the admin layout.
 * RTL: logical properties only — see .claude/rules/rtl.md.
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useCallback, useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { SkeletonList } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Button from "@/components/ui/Button";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import Dialog from "@/components/ui/Dialog";
import Textarea from "@/components/ui/Textarea";
import StatePill from "@/components/ui/StatePill";
import SHARED from "@/lib/server-form-constants.json";
import AdminEmpty from "@/components/admin/AdminEmpty";
import NameTakenBy from "@/components/admin/NameTakenBy";

export default function AdminNameChangeRequestsPage() {
  const t = useTranslations("admin.name_change_requests");
  const tc = useTranslations("admin");
  const locale = useLocale();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(null);
  // A rejection waits for a second press: it cannot be taken back here.
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState("");

  const STATUS_LABELS = {
    pending: t("status.pending"),
    approved: t("status.approved"),
    rejected: t("status.rejected"),
  };

  const STATUS_TONE = {
    pending: "warning",
    approved: "success",
    rejected: "error",
  };

  // A failed read is an error with a retry, never the empty line: «nothing
  // here» on a queue nobody could read looks like good news.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    api
      .get("/admin/name-change-requests", { params: { status: "pending" } })
      .then((r) => setRequests(Array.isArray(r.data) ? r.data : []))
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  if (loadFailed) {
    return (
      <div className="space-y-6" dir="rtl">
        <PageTitle kind="tool">{t("title")}</PageTitle>
        <AdminLoadError
          testId="name-change-load-error"
          message={t("load_error")}
          onRetry={() => {
            setLoadFailed(false);
            setLoading(true);
            load();
          }}
        />
      </div>
    );
  }

  const closeReject = () => {
    setRejecting(null);
    setReason("");
  };

  const review = async (requestId, status, reasonForBusiness = "") => {
    setActionLoading(requestId);
    try {
      await api.patch(`/admin/name-change-requests/${requestId}`, {
        status,
        // MEH-4467: the business reads it in the email about the rejection.
        ...(reasonForBusiness ? { reason_for_business: reasonForBusiness } : {}),
      });
      // Drop the row rather than recolour it: this queue is filtered to
      // ?status=pending, so a decided request no longer belongs to the list
      // being displayed. Leaving it would show a row the next reload won't.
      setRequests((prev) => prev.filter((r) => r.id !== requestId));
      // Only this row's own window: another row's may be open with a typed note.
      setRejecting((open) => (open?.id === requestId ? null : open));
      showToast.success(
        status === "approved" ? t("approved_toast") : t("rejected_toast")
      );
    } catch {
      showToast.error(t("update_error"));
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) return <SkeletonList count={3} label={tc("common.loading_f")} />;

  return (
    <>
      <div className="space-y-6" dir="rtl">
        <div>
          <PageTitle kind="tool" tabIndex={-1}>{t("title")}</PageTitle>
          <p className="text-muted text-sm mt-1">
            {t("subtitle", { count: requests.length })}
          </p>
        </div>

        {requests.length === 0 && (
          <AdminEmpty testId="name-change-queue-empty">
            {t("empty")}
          </AdminEmpty>
        )}

        <AdminPagedList rows={requests} className="space-y-6">
          {(shown) =>
            shown.map((r) => (
              <Card padding="lg"
                key={r.id}
                className="space-y-4"
                data-testid="name-change-queue-row"
              >
                {/* The comparison is the whole point of this screen — old and new
                    side by side on desktop, stacked on mobile. `current_name` is the
                    value STORED AT FILING, not a live read: producers.name can move
                    between filing and review, and the admin must judge the change she
                    was actually asked to approve. */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm font-semibold text-fg-muted mb-1">
                      {t("current_label")}
                    </p>
                    <p className="text-base text-text" data-testid="name-change-old">
                      {r.current_name}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-fg-muted mb-1">
                      {t("requested_label")}
                    </p>
                    <p
                      className="text-base font-bold text-primary-dark"
                      data-testid="name-change-new"
                    >
                      {r.requested_name}
                    </p>
                  </div>
                </div>

                <NameTakenBy businesses={r.taken_by} />

                {r.reason && (
                  <div>
                    <p className="text-sm font-semibold text-fg-muted mb-1">
                      {t("reason_label")}
                    </p>
                    <p className="text-sm text-text">{r.reason}</p>
                  </div>
                )}

                <div className="flex items-center gap-2 flex-wrap">
                  <StatePill tone={STATUS_TONE[r.status]}>{STATUS_LABELS[r.status] || r.status}</StatePill>
                  {formatEventDate(r.created_at, locale) && (
                    <span className="text-xs text-fg-muted">
                      {formatEventDate(r.created_at, locale)}
                    </span>
                  )}
                </div>

                {r.status === "pending" && (
                  <ActionRow>
                    <Button
                      type="button"
                      onClick={() => review(r.id, "approved")}
                      busy={actionLoading === r.id}
                      variant="primary" size="sm"
                      data-testid="name-change-approve"
                    >
                      {t("approve")}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => (setReason(""), setRejecting(r))}
                      busy={actionLoading === r.id}
                      variant="outlined" size="sm"
                      data-testid="name-change-reject"
                    >
                      {t("reject")}
                    </Button>
                  </ActionRow>
                )}
              </Card>
            ))
          }
        </AdminPagedList>

      </div>
      {/* Outside the stack: `space-y` would push the overlay down 24px. */}
      {rejecting && (
        <Dialog mobileSheet onClose={closeReject} closeOnBackdrop={false} fallbackFocus={() => document.querySelector("h1")} size="sm" labelledBy="name-reject-title" testId="name-change-reject-dialog">
          <Heading level={2} size={3} id="name-reject-title" className="mb-2">
            {t("reject_title", { name: rejecting.requested_name })}
          </Heading>
          <p className="text-sm text-fg-muted mb-3">{t("reject_body", { name: rejecting.current_name })}</p>
          <Textarea
            label={t("reject_reason_label")}
            value={reason}
            {...serverTextLimit(SHARED.field_max.ProducerNameChangeRequestUpdate.reason_for_business)}
            onChange={(e) => setReason(e.target.value)}
            data-testid="name-change-reject-reason"
          />
          <ActionRow className="mt-4">
            <Button
              type="button"
              variant="primary"
              size="sm"
              busy={actionLoading === rejecting.id}
              className="min-h-touch md:min-h-8"
              onClick={() => review(rejecting.id, "rejected", reason.trim())}
              data-testid="name-change-reject-confirm"
            >
              {t("reject_confirm")}
            </Button>
            <Button type="button" variant="outlined" size="sm" className="min-h-touch md:min-h-8" onClick={closeReject}>
              {tc("common.cancel")}
            </Button>
          </ActionRow>
        </Dialog>
      )}
    </>
  );
}
