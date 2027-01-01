// @ts-check
"use client";

/**
 * Module:   ReviewReportMenu
 * Purpose:  The ⋮ at the top-end of a review card, with one item
 *           «דיווח על הביקורת» that opens the report dialog (MEH-3260).
 *           Guests, signed-in visitors and the business owner may report;
 *           the review's own author does not see the menu.
 * Touches:  POST /reports/review (routers/report_info.py) — email to the
 *           admin only, no automatic action on the review.
 * Does NOT: hide or delete anything (admin does that on /admin/reviews), or
 *           decide who may see the review. The menu shell is
 *           admin/AdminRowMenu.jsx (`touch` = 44px public target); the
 *           dialog shell is ui/Dialog.jsx, modelled on ReportInfoModal.jsx.
 * Related:  components/ReviewsSection.jsx (public card),
 *           app/[locale]/producer/dashboard/reviews/page.js (owner card).
 * History:  MEH-3260 (creation; placement option א and copy decided on
 *           review, 14/11).
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { useTranslations } from "next-intl";
import AdminRowMenu from "@/components/admin/AdminRowMenu";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import ModalSendRow from "@/components/ModalSendRow";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import api from "@/lib/api";
import { refusalText } from "@/lib/errors";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import { showToast } from "@/lib/toast";
import { useAuth } from "@/lib/auth-context";
import { useAccountPrefillValue } from "@/lib/use-account-prefill";
import SHARED from "@/lib/server-form-constants.json";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";
import { REVIEW_REPORT_REASONS } from "@/lib/server-lists";

/**
 * @param {{ reviewId: string, producerId: string, onClose: () => void }} props
 */
function ReviewReportDialog({ reviewId, producerId, onClose }) {
  const t = useTranslations("reviews.report");
  const tInfo = useTranslations("modals.report_info");
  const tMissing = useTranslations("forms.missing");
  const [form, setForm, forgetForm] = useKeptDraft(`review-report:${reviewId}`, { reason: "", details: "", email: "" });
  const { reason, details, email } = form;
  /** @param {(old: string) => string} change */
  const setEmail = (change) => setForm((old) => ({ ...old, email: change(old.email) }));
  useAccountPrefillValue(setEmail, "email");
  const [loading, setLoading] = useState(false);

  const needsDetails = reason === "other";
  const reasonId = `review-report-reason-${reviewId}`;
  const detailsId = `review-report-details-${reviewId}`;
  const emailId = `review-report-email-${reviewId}`;
  const missing = useMissingFields([
    { id: reasonId, problem: reason === "" && tMissing("reason") },
    { id: detailsId, problem: needsDetails && !details.trim() && tMissing("details") },
    { id: emailId, problem: email.trim() !== "" && !validateEmail(email) && tMissing("email_invalid") },
  ]);

  /** @param {any} e */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || missing.stop()) return;
    const host = e.currentTarget;
    setLoading(true);
    try {
      await api.post("/reports/review", {
        producer_slug: producerId,
        review_id: reviewId,
        reason,
        details: details.trim() || null,
        reporter_email: email.trim() || null,
      }, ...(await humanCheck("report", host)));
      showToast.success(t("success_toast"), { duration: 4000 });
      forgetForm();
      onClose();
    } catch (err) {
      showToast.error(refusalText(err) || robotRefusal(err) || tInfo("toasts.error"));
    } finally {
      setLoading(false);
    }
  };

  const titleId = `review-report-title-${reviewId}`;
  return (
    <Dialog labelledBy={titleId} size="sm" mobileSheet onClose={onClose}>
      <Heading level={2} size={3} id={titleId} className="mb-2">
        {t("dialog_title")}
      </Heading>
      <p className="text-sm text-fg-muted mb-4">{t("dialog_intro")}</p>
      <form noValidate onSubmit={handleSubmit} onPointerDown={() => startHumanCheck("report")} onChange={() => startHumanCheck("report")} className="space-y-4">
        <fieldset className="space-y-1">
          <legend className="sr-only">{t("dialog_title")}</legend>
          {REVIEW_REPORT_REASONS.map((r, i) => (
            <label
              key={r}
              className="flex items-center gap-3 min-h-11 text-sm text-text cursor-pointer"
            >
              <input
                id={i === 0 ? reasonId : undefined}
                type="radio"
                name={reasonId}
                value={r}
                checked={reason === r}
                onChange={() => setForm((old) => ({ ...old, reason: r }))}
                data-autofocus={i === 0 ? true : undefined}
                className="accent-primary size-4"
              />
              {t(`reason_${r}`)}
            </label>
          ))}
          {missing.of(reasonId) && (
            <InlineMessage size="xs">{missing.of(reasonId)}</InlineMessage>
          )}
        </fieldset>

        <Textarea
          id={detailsId}
          error={missing.of(detailsId)}
          label={needsDetails ? t("details_required") : t("details_label")}
          required={needsDetails}
          {...serverTextLimit(SHARED.field_max.ReviewReportCreate.details)}
          rows={3}
          value={details}
          onChange={(/** @type {any} */ e) => setForm((old) => ({ ...old, details: e.target.value }))}
          className="text-start resize-none"
        />

        <Input
          size="sm"
          id={emailId}
          error={missing.of(emailId)}
          type="email"
          label={tInfo("email_label")}
          autoComplete="email"
          maxLength={SHARED.field_max.ReviewReportCreate.reporter_email}
          value={email}
          onChange={(/** @type {any} */ e) => setEmail(() => e.target.value)}
          className="text-start"
        />

        <ModalSendRow t={tInfo} submitLabel={t("submit")} loading={loading} onClose={onClose} />
      </form>
    </Dialog>
  );
}

/**
 * @param {{ review: { id: string, user_id?: string | null }, producerId: string, authorName: string }} props
 */
export default function ReviewReportMenu({ review, producerId, authorName }) {
  const t = useTranslations("reviews.report");
  const { user, loading } = useAuth();
  const [open, setOpen] = useState(false);

  // Wait for the session: before it loads, the author would briefly see the
  // menu on her own review.
  if (loading) return null;
  // The author does not report her own review (she can edit or delete it).
  if (user && review.user_id && String(user.id) === String(review.user_id)) return null;

  return (
    <>
      <AdminRowMenu
        touch
        ariaLabel={t("menu_aria", { user: authorName })}
        items={[{ key: "report", label: t("report_link"), onSelect: () => setOpen(true) }]}
      />
      {open && (
        <ReviewReportDialog
          reviewId={review.id}
          producerId={producerId}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
