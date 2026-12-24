// @ts-check
"use client";

import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { formatEventDate } from "@/lib/format-date";
import { israelToday } from "@/lib/israel-date";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { KASHRUT_BUSINESS_PORTAL_URL } from "@/lib/official-registries";
import InfoTooltip from "@/components/InfoTooltip";
import AdminPackagingStamps from "@/components/admin/AdminPackagingStamps"; // MEH-4254
import { useBadgeCodeLabel } from "@/lib/use-badge-code-label"; // MEH-4159: kashrut and certificate codes
import { SkeletonTable } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import DateField from "@/components/ui/DateField";
import KashrutCertReading from "@/components/admin/KashrutCertReading";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { useAdminList } from "@/lib/use-admin-list";
import ExternalLink from "@/components/ui/ExternalLink";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import Pressable from "@/components/ui/Pressable";

function shortDate(iso, locale) {
  if (!iso) return "—";
  return formatEventDate(iso, locale, { day: "2-digit", month: "2-digit", year: "numeric" });
}

// MEH-2518: the server accepts tomorrow … today+400 (Israel calendar,
// KASHRUT_EXPIRY_MAX_DAYS); the picker offers the same window.
function israelDateOffset(days) {
  return israelToday(new Date(Date.now() + days * 86400000));
}

export default function AdminKashrutPage() {
  const t = useTranslations("admin");
  // The badge pill reads the public page's own words (MEH-1852 chunk B), for a
  // kashrut code and for a certificate code (MEH-4159).
  const labelOf = useBadgeCodeLabel();
  const locale = useLocale();
  const [statusFilter, setStatusFilter] = useState("pending");
  // MEH-4467: the queue is a cached read (useAdminList), not a load() that an
  // effect calls. A failed read shows an error with a retry, never «no requests».
  const list = useAdminList("/admin/kashrut", { params: { status: statusFilter } });
  const { rows } = list;
  // «נסו שוב» shows the loading rows; rows already on screen stay when a
  // later read fails, with the error above them.
  const loading = list.loading || (Boolean(list.error) && list.validating && rows.length === 0);
  const [rejectModal, setRejectModal] = useState(null); // request id
  const [rejectNotes, setRejectNotes] = useState("");
  // MEH-2518: approve asks for the expiry printed on the certificate (it used
  // to invent approval + 365 days); revoke takes an approved badge down.
  const [approveModal, setApproveModal] = useState(null); // request id
  const [approveDate, setApproveDate] = useState("");
  const [revokeModal, setRevokeModal] = useState(null); // request id
  const [revokeNotes, setRevokeNotes] = useState("");
  const [busy, setBusy] = useState(false);
  // MEH-1673: expiry reminders. `reminders` holds the LAST response — dry-run
  // or real — and `remindersSent` says which, so the panel can never show a
  // preview and a result in the same state.
  const [reminders, setReminders] = useState(null);
  const [remindersSent, setRemindersSent] = useState(false);
  const [remindersBusy, setRemindersBusy] = useState(false);

  const approveRow = approveModal ? rows.find((r) => r.id === approveModal) : null;

  const load = list.reload;

  async function approve(id) {
    if (!approveDate) return;
    setBusy(true);
    try {
      await api.post(`/admin/kashrut/${id}/approve`, { expires_on: approveDate });
      showToast.success(t("kashrut.approved_toast"));
      setApproveModal(null);
      setApproveDate("");
      load();
    } catch (e) {
      showToast.error(detailToMessage(e.response?.data?.detail) || t("common.error_generic"));
    }
    setBusy(false);
  }

  async function reject(id) {
    setBusy(true);
    try {
      await api.post(`/admin/kashrut/${id}/reject`, { notes: rejectNotes });
      showToast.success(t("kashrut.rejected_toast"));
      setRejectModal(null);
      setRejectNotes("");
      load();
    } catch (e) {
      showToast.error(detailToMessage(e.response?.data?.detail) || t("common.error_generic"));
    }
    setBusy(false);
  }

  async function revoke(id) {
    setBusy(true);
    try {
      await api.post(`/admin/kashrut/${id}/revoke`, { notes: revokeNotes });
      showToast.success(t("kashrut.revoked_toast"));
      setRevokeModal(null);
      setRevokeNotes("");
      load();
    } catch (e) {
      showToast.error(detailToMessage(e.response?.data?.detail) || t("common.error_generic"));
    }
    setBusy(false);
  }

  // MEH-1673: `send` false → dry-run preview; true → the real send. Both hit
  // the same endpoint; only the query flag differs, so the preview the admin
  // approves and the batch that goes out cannot drift apart.
  async function runReminders(send) {
    setRemindersBusy(true);
    try {
      const r = await api.post("/admin/kashrut/expiry-reminders", null, {
        params: { dry_run: !send },
      });
      setReminders(r.data);
      setRemindersSent(send);
      if (send) showToast.success(t("kashrut.reminders.sent_toast", { count: r.data.sent_count }));
    } catch (e) {
      showToast.error(detailToMessage(e.response?.data?.detail) || t("common.error_generic"));
    }
    setRemindersBusy(false);
  }

  return (
    <div dir="rtl">
      <div className="mb-5">
        <PageTitle kind="tool" className="mb-1">
          {t("kashrut.title")}
          <InfoTooltip
            content={t("kashrut.tooltip")}
            label={t("kashrut.tooltip_label")}
            position="bottom"
          />
        </PageTitle>
        <p className="text-sm text-fg-muted">
          {t("kashrut.subtitle")}
        </p>
        {/* MEH-1271: manual cross-check of the kashrut certificate against the
            official gov.il kashrut business portal (by business name / validity). */}
        <ExternalLink
          href={KASHRUT_BUSINESS_PORTAL_URL}
          newTab
          className="tap-area inline-flex items-center gap-1 text-xs text-primary hover:underline mt-2"
        >
          <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
          {t("kashrut.portal_link")}
        </ExternalLink>
      </div>
      <div className="mb-6">
        <Select inline size="sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label={t("producers.table.columns.status")}
        >
          <option value="pending">{t("kashrut.status.pending")}</option>
          <option value="approved">{t("kashrut.status.approved")}</option>
          <option value="rejected">{t("kashrut.status.rejected")}</option>
          <option value="revoked">{t("kashrut.status.revoked")}</option>
        </Select>
      </div>

      {list.error && !loading && (
        <AdminLoadError testId="kashrut-load-error" message={t("kashrut.load_error")} onRetry={() => load()} />
      )}

      {loading ? (
        <SkeletonTable rows={5} cols={5} label={t("common.loading_f")} />
      ) : rows.length === 0 ? (
        !list.error && (
          <p className="text-fg-muted">{t("kashrut.no_requests")}</p>
        )
      ) : (
        <AdminPagedList rows={rows} resetKey={statusFilter}>
          {(shown) => (
            <div className="overflow-x-auto rounded-md border border-border">
              {/* MEH-2426: one card per row below md (globals.css .table-stack). */}
              <table className="w-full text-sm">
                <thead className="bg-green-50">
                  <tr>
                    <th className="text-start px-4 py-3 font-semibold">{t("kashrut.columns.producer")}</th>
                    <th className="text-start px-4 py-3 font-semibold">{t("kashrut.columns.badge")}</th>
                    <th className="text-start px-4 py-3 font-semibold">{t("kashrut.columns.cert")}</th>
                    <th className="text-start px-4 py-3 font-semibold">{t("kashrut.columns.date")}</th>
                    <th className="text-start px-4 py-3 font-semibold">{t("kashrut.columns.notes")}</th>
                    {(statusFilter === "pending" || statusFilter === "approved") && (
                      <th className="text-start px-4 py-3 font-semibold">{t("kashrut.columns.actions")}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shown.map((row) => (
                    <tr key={row.id} className="hover:bg-green-50/50 transition">
                      <td className="px-4 py-3 font-medium">{row.producer_name || "—"}</td>
                      <td className="px-4 py-3" data-label={t("kashrut.columns.badge")}>
                        <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/5 text-primary px-2 py-0.5 text-xs font-medium">
                          {labelOf(row.badge_code)}
                        </span>
                        {/* MEH-4159: a certificate badge has its own expiry. */}
                        {row.status === "approved" && row.expires_on && (
                          <span className="block text-xs text-fg-muted mt-1">
                            {t(row.expires_on >= israelDateOffset(0) ? "producers.claim.expires" : "kashrut.expired_on", {
                              date: shortDate(row.expires_on, locale),
                            })}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3" data-label={t("kashrut.columns.cert")}>
                        {row.cert_url ? (
                          <ExternalLink
                            href={row.cert_url}
                            newTab
                            className="tap-area text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current text-xs"
                          >
                            {t("kashrut.cert_view")}
                          </ExternalLink>
                        ) : (
                          <span className="text-fg-muted text-xs">{t("kashrut.no_cert")}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-fg-muted" data-label={t("kashrut.columns.date")}>{shortDate(row.created_at, locale)}</td>
                      <td className="px-4 py-3 text-fg-muted text-xs" data-label={t("kashrut.columns.notes")}>{row.notes || "—"}</td>
                      {statusFilter === "pending" && (
                        <td className="px-4 py-3" data-cell="actions">
                          <div className="flex gap-2">
                            <Button variant="primary" size="sm"
                              onClick={() => { setApproveModal(row.id); setApproveDate(""); }}
                              disabled={busy}
                            >
                              {t("kashrut.actions.approve")}
                            </Button>
                            <Pressable
                              onClick={() => { setRejectModal(row.id); setRejectNotes(""); }}
                              disabled={busy}
                              className="bg-surface border border-danger-300 text-danger-600 text-xs px-3 py-1.5 rounded-full hover:bg-danger-50 transition disabled:opacity-50"
                            >
                              {t("kashrut.actions.reject")}
                            </Pressable>
                          </div>
                        </td>
                      )}
                      {statusFilter === "approved" && (
                        <td className="px-4 py-3" data-cell="actions">
                          <Pressable
                            onClick={() => { setRevokeModal(row.id); setRevokeNotes(""); }}
                            disabled={busy}
                            className="bg-surface border border-danger-300 text-danger-600 text-xs px-3 py-1.5 rounded-full hover:bg-danger-50 transition disabled:opacity-50"
                          >
                            {t("kashrut.actions.revoke")}
                          </Pressable>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPagedList>
      )}

      {/* MEH-2518: approve modal — the expiry printed on the certificate. */}
      {approveModal && (
        <Dialog closeOnBackdrop={false}
          labelledBy="kashrut-approve-title"
          dismissible={!busy}
          onClose={() => setApproveModal(null)}
        >
            <h2 id="kashrut-approve-title" className="font-semibold text-lg mb-3">{t("kashrut.approve_modal.title")}</h2>
            {/* MEH-4238: the AI reads the certificate and fills the date she would type. */}
            {approveRow && (
              <KashrutCertReading
                key={approveRow.id}
                producerId={approveRow.producer_id}
                certUrl={approveRow.cert_url}
                onExpiry={(iso) => {
                  if (approveDate) return false;
                  setApproveDate(iso);
                  return true;
                }}
              />
            )}
            <label htmlFor="kashrut-expires-on" className="text-sm font-medium block mb-1.5">
              {t("kashrut.approve_modal.date_label")}
            </label>
            <DateField
              size="sm"
              id="kashrut-expires-on"
              required
              min={israelDateOffset(1)}
              max={israelDateOffset(400)}
              value={approveDate}
              onChange={setApproveDate}
            />
            {/* MEH-4238: an empty date field shows today's date on an iPhone; say it is empty. */}
            {!approveDate && (
              <p className="text-xs text-error mt-2" data-testid="kashrut-no-date">{t("kashrut.approve_modal.no_date")}</p>
            )}
            <p className="text-xs text-fg-muted mt-2">{t("kashrut.approve_modal.hint")}</p>
            {/* MEH-4159: a lab analysis usually carries no printed expiry. */}
            {approveRow?.badge_code === "olive-oil-lab" && (
              <p className="text-xs text-fg-muted mt-2" data-testid="lab-expiry-hint">{t("kashrut.approve_modal.lab_hint")}</p>
            )}
            <div className="flex gap-3 mt-4">
              <Pressable
                onClick={() => setApproveModal(null)}
                className="flex-1 border border-border rounded-full py-2 text-sm"
              >
                {t("common.cancel")}
              </Pressable>
              <Button
                onClick={() => approve(approveModal)}
                disabled={busy || !approveDate}
                variant="primary" size="sm" className="flex-1"
              >
                {busy ? t("kashrut.approve_modal.submitting") : t("kashrut.approve_modal.submit")}
              </Button>
            </div>
        </Dialog>
      )}

      {/* MEH-2518: revoke modal — takes an approved badge down. */}
      {revokeModal && (
        <Dialog closeOnBackdrop={false}
          labelledBy="kashrut-revoke-title"
          dismissible={!busy}
          onClose={() => setRevokeModal(null)}
        >
            <h2 id="kashrut-revoke-title" className="font-semibold text-lg mb-3">{t("kashrut.revoke_modal.title")}</h2>
            <p className="text-sm text-fg-muted mb-3">{t("kashrut.revoke_modal.body")}</p>
            <Textarea inline size="sm" rows={2}
              value={revokeNotes}
              onChange={(e) => setRevokeNotes(e.target.value)}
              placeholder={t("kashrut.revoke_modal.placeholder")}
              aria-labelledby="kashrut-revoke-title"
              className="w-full resize-none h-24"
            />
            <div className="flex gap-3 mt-4">
              <Pressable
                onClick={() => setRevokeModal(null)}
                className="flex-1 border border-border rounded-full py-2 text-sm"
              >
                {t("common.cancel")}
              </Pressable>
              <Button variant="danger" size="sm"
                onClick={() => revoke(revokeModal)}
                disabled={busy}
                className="flex-1"
              >
                {busy ? t("kashrut.revoke_modal.submitting") : t("kashrut.revoke_modal.submit")}
              </Button>
            </div>
        </Dialog>
      )}

      {/* Reject modal */}
      {rejectModal && (
        <Dialog closeOnBackdrop={false}
          labelledBy="kashrut-reject-title"
          dismissible={!busy}
          onClose={() => setRejectModal(null)}
        >
            <h2 id="kashrut-reject-title" className="font-semibold text-lg mb-3">{t("kashrut.reject_modal.title")}</h2>
            <Textarea inline size="sm" rows={2}
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
              placeholder={t("kashrut.reject_modal.placeholder")}
              aria-labelledby="kashrut-reject-title"
              className="w-full resize-none h-24"
            />
            <div className="flex gap-3 mt-4">
              <Pressable
                onClick={() => setRejectModal(null)}
                className="flex-1 border border-border rounded-full py-2 text-sm"
              >
                {t("common.cancel")}
              </Pressable>
              <Button variant="danger" size="sm"
                onClick={() => reject(rejectModal)}
                disabled={busy}
                className="flex-1"
              >
                {busy ? t("kashrut.reject_modal.submitting") : t("kashrut.reject_modal.submit")}
              </Button>
            </div>
        </Dialog>
      )}
      <div className="mt-8">
      {/* MEH-4254: product package stamps — a product fact, not the badge above. */}
      <AdminPackagingStamps />
      {/* MEH-1673: expiry reminders. Dry-run first, always — the send button
          only appears once a preview exists, so nobody can fire the batch
          without having seen exactly who receives it. */}
      <div className="mb-6 rounded-md border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-text">{t("kashrut.reminders.title")}</h2>
            <p className="text-xs text-fg-muted mt-0.5">{t("kashrut.reminders.subtitle")}</p>
          </div>
          <Pressable
            type="button"
            onClick={() => runReminders(false)}
            disabled={remindersBusy}
            className="min-h-touch md:min-h-0 bg-surface border border-border text-text text-sm px-4 py-2 rounded-full hover:border-primary hover:text-primary transition disabled:opacity-50"
          >
            {remindersBusy ? t("kashrut.reminders.loading") : t("kashrut.reminders.preview")}
          </Pressable>
        </div>

        {reminders && (
          <div className="mt-4" data-testid="expiry-reminders-result">
            {reminders.total === 0 ? (
              <p className="text-sm text-fg-muted">{t("kashrut.reminders.none")}</p>
            ) : (
              <>
                <p className="text-sm text-text mb-2">
                  {remindersSent
                    ? t("kashrut.reminders.result_summary", {
                        sent: reminders.sent_count,
                        failed: reminders.failed_count,
                      })
                    : t("kashrut.reminders.preview_summary", { count: reminders.total })}
                </p>
                <ul className="divide-y divide-border border-y border-border text-sm">
                  {reminders.rows.map((row) => (
                    <li
                      key={row.producer_id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <span className="font-medium">{row.name}</span>
                      <span className="text-fg-muted text-xs flex items-center gap-3">
                        <span dir="ltr">{row.phone_masked}</span>
                        <span>{shortDate(row.expires_at, locale)}</span>
                        {row.sent === true && (
                          <span className="text-primary">{t("kashrut.reminders.row_sent")}</span>
                        )}
                        {row.sent === false && (
                          <span className="text-danger-600">
                            {row.error || t("kashrut.reminders.row_failed")}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                {!remindersSent && (
                  <Button
                    type="button"
                    onClick={() => runReminders(true)}
                    disabled={remindersBusy}
                    variant="primary" size="sm" className="mt-3"
                  >
                    {t("kashrut.reminders.send_now")}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
