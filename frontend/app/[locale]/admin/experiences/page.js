// @ts-check
"use client";

import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { MapPin, Leaf, CurrencyCircleDollar, Lightbulb } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { alreadyDecided } from "@/lib/already-decided";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import InfoTooltip from "@/components/InfoTooltip";
import { SkeletonTable } from "@/components/Skeleton";
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";
import AdminFeedbackModal from "@/components/admin/AdminFeedbackModal";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { useAdminList } from "@/lib/use-admin-list";
import Pressable from "@/components/ui/Pressable";
import ModerationStatusChip from "@/components/admin/ModerationStatusChip";
import Button from "@/components/ui/Button";

// Tab values map to admin.experiences.tabs.* keys; labels resolved in render
const TAB_VALUES = ["pending", "changes_requested", "approved", "rejected", "all"];

function shortDate(iso, locale) {
  if (!iso) return "—";
  return formatEventDate(iso, locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export default function AdminExperiencesPage() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const [tab, setTab] = useState("pending");
  // MEH-4467: the queue is a cached read (useAdminList), not a load() that
  // an effect calls; `reload` after a write.
  const list = useAdminList("/admin/experiences", { params: { status: tab } });
  const { rows } = list;
  // «נסו שוב» shows the loading rows; rows already on screen stay when a
  // later read fails, with the error above them.
  const loading = list.loading || (Boolean(list.error) && list.validating && rows.length === 0);
  const error = list.error
    ? detailToMessage(list.error.response?.data?.detail) || t("experiences.error_loading")
    : "";

  // Modal state for request-changes / reject
  const [modalEx, setModalEx] = useState(null);
  const [modalAction, setModalAction] = useState(null); // "changes" | "reject"
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  const load = list.reload;

  const approve = async (ex) => {
    setBusy(true);
    try {
      await api.post(`/admin/experiences/${ex.id}/approve`, undefined, {
        params: { expected_status: ex.status },
      });
      showToast.success(t("experiences.approve_toast"), { icon: <Leaf size={18} /> });
      load();
    } catch (e) {
      if (alreadyDecided(e)) load();
      showToast.error(detailToMessage(e.response?.data?.detail) || t("experiences.approve_error"));
    } finally {
      setBusy(false);
    }
  };

  const openModal = (ex, action) => {
    setModalEx(ex);
    setModalAction(action);
    setFeedback("");
  };

  const closeModal = () => {
    setModalEx(null);
    setModalAction(null);
    setFeedback("");
  };

  const submitModal = async () => {
    if (!modalEx || !modalAction) return;
    if (!feedback.trim()) {
      showToast.error(t("experiences.validate_feedback"));
      return;
    }
    setBusy(true);
    try {
      const endpoint =
        modalAction === "changes" ? "request-changes" : "reject";
      await api.post(`/admin/experiences/${modalEx.id}/${endpoint}`, {
        feedback: feedback.trim(),
        expected_status: modalEx.status,
      });
      showToast.success(
        modalAction === "changes" ? t("experiences.changes_toast") : t("experiences.reject_toast"),
      );
      closeModal();
      load();
    } catch (e) {
      if (alreadyDecided(e)) {
        closeModal();
        load();
      }
      showToast.error(detailToMessage(e.response?.data?.detail) || t("experiences.submit_error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageTitle kind="tool">
            {t("experiences.title")}
          </PageTitle>
          <p className="text-fg-muted text-sm mt-1">
            {t("experiences.subtitle")}
          </p>
        </div>
        <Link
          href="/experiences"
          target="_blank"
          className="tap-area text-primary text-sm hover:underline"
        >
          {t("experiences.public_link")}
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto">
        {TAB_VALUES.map((value) => (
          <Pressable
            key={value}
            onClick={() => setTab(value)}
            className={`min-h-touch md:min-h-0 px-4 py-2 rounded-full text-sm whitespace-nowrap transition ${
              tab === value
                ? "bg-primary text-white"
                : "bg-surface border border-border text-text hover:bg-green-50"
            }`}
          >
            {t(`experiences.tabs.${value}`)}
          </Pressable>
        ))}
      </div>

      {list.error && !loading && (
        <AdminLoadError testId="admin-experiences-load-error" message={error} onRetry={() => load()} />
      )}

      {loading ? (
        <SkeletonTable rows={5} cols={5} label={t("common.loading_f")} />
      ) : rows.length === 0 ? (
        !list.error && (
          <div className="bg-surface border border-border rounded-lg p-8 text-center text-fg-muted">
            {t("experiences.empty")}
          </div>
        )
      ) : (
        // MEH-2426: overflow-x-auto, not -hidden — between md and lg the six
        // columns can still outgrow the card, and -hidden clipped the actions
        // column out of reach. Below md the table is one card per row
        // (`.table-stack`, globals.css), so nothing scrolls sideways at all.
        <AdminPagedList rows={rows} resetKey={tab}>
          {(shown) => (
            <div className="bg-surface border border-border rounded-lg overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-green-50 text-fg-muted text-xs">
                  <tr>
                    <th className="text-start p-3 font-medium">{t("experiences.columns.title")}</th>
                    <th className="text-start p-3 font-medium">{t("experiences.columns.host")}</th>
                    <th className="text-start p-3 font-medium">{t("experiences.columns.date")}</th>
                    <th className="text-start p-3 font-medium">{t("experiences.columns.city")}</th>
                    <th className="text-start p-3 font-medium">{t("recipes.columns.status")}</th>
                    <th className="text-start p-3 font-medium">
                      {t("experiences.columns.claude")}
                      <InfoTooltip
                        content={t("experiences.claude_tooltip")}
                        label={t("experiences.claude_tooltip_label")}
                        position="bottom"
                      />
                    </th>
                    <th className="text-start p-3 font-medium">{t("experiences.columns.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((ex) => (
                    <ExperienceRow
                      key={ex.id}
                      ex={ex}
                      busy={busy}
                      t={t}
                      locale={locale}
                      onApprove={approve}
                      onChanges={(row) => openModal(row, "changes")}
                      onReject={(row) => openModal(row, "reject")}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPagedList>
      )}

      {/* Feedback modal — MEH-3623: shared with the other admin queue */}
      {modalEx && (
        <AdminFeedbackModal
          ns="experiences"
          t={t}
          action={modalAction}
          itemLine={`"${modalEx.title}"${modalEx.host?.name ? `, ${modalEx.host.name}` : ""}`}
          feedback={feedback}
          onFeedback={setFeedback}
          busy={busy}
          onClose={closeModal}
          onSubmit={submitModal}
        />
      )}
    </div>
  );
}

function decisionNote(ex) {
  if (ex.status === "rejected") return ex.rejection_reason;
  return ex.status === "changes_requested" ? ex.admin_feedback : null;
}

// MEH-2426: the AI verdict rendered raw ("PENDING"). Labels are the ones the
// column tooltip already defines (ממתין / דורש תיקון) plus the recipes queue's
// approved/rejected; an unknown value still shows as-is rather than vanishing.
const MODERATION_LABEL_KEYS = ["PENDING", "FLAGGED", "APPROVED", "REJECTED"];

function moderationLabel(status, t) {
  if (!status) return "—";
  return MODERATION_LABEL_KEYS.includes(status)
    ? t(`experiences.moderation_labels.${status}`)
    : status;
}

function ExperienceRow({ ex, busy, t, locale, onApprove, onChanges, onReject }) {
  const [expanded, setExpanded] = useState(false);
  // MEH-2840: the host dashboard's own «מבוטלת» — approving does not
  // reactivate a host-cancelled experience, so the admin sees it first.
  const tHost = useTranslations("dashboard.producer.manage_experiences");
  const tWhen = useTranslations("experiences.new"); // MEH-4020
  const tPrice = useTranslations("product_price"); // MEH-4423
  const modBadge =
    ex.moderation_status === "FLAGGED"
      ? "bg-warning-100 text-warning-800"
      : ex.moderation_status === "APPROVED"
      ? "bg-green-50 text-primary"
      : "bg-background-alt text-fg-muted";

  return (
    <>
      <tr className="border-t border-border hover:bg-green-50/30">
        <td className="p-3">
          <Pressable
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="min-h-touch md:min-h-8 font-medium text-text hover:text-primary text-start"
          >
            {ex.title}
          </Pressable>
          {ex.is_active === false && (
            <span className={`ms-2 text-xs px-2 py-0.5 rounded-full ${STATUS_CLASSES.warning}`}>
              {tHost("badge_inactive")}
            </span>
          )}
        </td>
        <td className="p-3 text-fg-muted" data-label={t("experiences.columns.host")}>{ex.host?.name || "—"}</td>
        <td className="p-3 text-fg-muted" data-label={t("experiences.columns.date")}>
          {/* MEH-4020: the date of a by-arrangement workshop is a placeholder. */}
          {ex.by_arrangement ? tWhen("when_by_arrangement") : shortDate(ex.event_date, locale)}
        </td>
        <td className="p-3 text-fg-muted" data-label={t("experiences.columns.city")}>{ex.city || "—"}</td>
        <td className="p-3" data-label={t("recipes.columns.status")}>
          <ModerationStatusChip status={ex.status} />
        </td>
        <td className="p-3" data-label={t("experiences.columns.claude")}>
          <span className={`text-xs px-2 py-1 rounded-full ${modBadge}`}>
            {moderationLabel(ex.moderation_status, t)}
          </span>
        </td>
        <td className="p-3" data-cell="actions">
          <div className="flex gap-1 flex-wrap">
            {ex.status !== "approved" && (
              <Button variant="primary" size="sm"
                onClick={() => onApprove(ex)}
                disabled={busy}
              >
                {t("experiences.actions.approve")}
              </Button>
            )}
            {ex.status !== "changes_requested" && (
              <Pressable
                onClick={() => onChanges(ex)}
                disabled={busy}
                className="bg-accent text-white px-3 py-1 rounded-full text-xs hover:opacity-90 disabled:opacity-50"
              >
                {t("experiences.actions.changes")}
              </Pressable>
            )}
            {ex.status !== "rejected" && (
              <Button variant="danger" size="sm"
                onClick={() => onReject(ex)}
                disabled={busy}
              >
                {t("experiences.actions.reject")}
              </Button>
            )}
            <Link
              href={`/experiences/${ex.id}?preview=1`}
              target="_blank"
              className="text-primary text-xs px-2 py-1 underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current min-h-touch md:min-h-8"
            >
              {t("experiences.actions.view")}
            </Link>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="bg-green-50/20 border-t border-border">
          <td colSpan={7} className="p-4">
            <div className="text-sm space-y-2 text-text">
              <p className="whitespace-pre-wrap">{ex.description}</p>
              {ex.address && (
                <p className="text-fg-muted inline-flex items-center gap-1">
                  <MapPin size={14} className="text-primary" aria-hidden="true" />
                  {ex.address}
                </p>
              )}
              {/* MEH-4423: «מחיר בפנייה» — the reviewer sees what the page will say. */}
              {ex.price_on_request && (
                <p className="text-fg-muted inline-flex items-center gap-1" data-testid="admin-experience-price-on-request">
                  <CurrencyCircleDollar size={14} className="text-primary" aria-hidden="true" />
                  {tPrice("varies")}
                </p>
              )}
              {!ex.price_on_request && ex.price_per_person != null && (
                <p className="text-fg-muted inline-flex items-center gap-1">
                  <CurrencyCircleDollar size={14} className="text-primary" aria-hidden="true" />
                  {Number(ex.price_per_person) === 0
                    ? t("experiences.free")
                    : t("experiences.price_per_person", { price: ex.price_per_person })}
                </p>
              )}
              {ex.requirements && (
                <p>
                  <span className="font-medium">{t("experiences.requirements_label")}</span> {ex.requirements}
                </p>
              )}
              {/* What the admin wrote to the host. Both texts stay on the row
                  after a later decision, so each shows only in its own status. */}
              {decisionNote(ex) && (
                <p className="whitespace-pre-wrap" data-testid="admin-experience-decision-note">
                  <span className="font-medium">
                    {t(ex.status === "rejected" ? "experiences.modal.reject_label" : "experiences.modal.changes_label")}:
                  </span>{" "}
                  {decisionNote(ex)}
                </p>
              )}
              {ex.moderation_reason && (
                <div className="mt-3 bg-surface border border-border rounded-md p-3">
                  <p className="font-medium text-xs mb-1">
                    {t("experiences.claude_preview")}
                  </p>
                  <p className="text-xs text-fg-muted">
                    {ex.moderation_reason}
                  </p>
                  {ex.moderation_suggestion && (
                    <p className="text-xs text-fg-muted mt-1 inline-flex items-center gap-1">
                      <Lightbulb size={14} weight="fill" className="text-warning-500" aria-hidden="true" />
                      {ex.moderation_suggestion}
                    </p>
                  )}
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
