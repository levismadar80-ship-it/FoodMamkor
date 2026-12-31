// @ts-check
"use client";

/**
 * Module:   BusinessReportDialog
 * Purpose:  «דיווח על עסק» on a business page: what kind of problem (food safety
 *           first), a few words, and an optional email to answer to. Open to
 *           guests since 27/12/2026: whoever got sick should not need an account.
 * Touches:  POST /producers/{id}/report (routers/reports.py): a row on
 *           /admin/reports and an email to the admin.
 * Does NOT: hide the business, or report one item of it (ReportButton.jsx with
 *           `kind`, signed-in only) or a wrong detail (ReportInfoModal.jsx).
 * Related:  ReviewReportMenu.jsx (the same question, for a review);
 *           __tests__/BusinessReportDialog.test.jsx.
 * History:  MEH-1266 (split out of ReportButton.jsx, Sapir 26/12/2026).
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { useTranslations } from "next-intl";
import CollectionNotice from "@/components/CollectionNotice";
import Dialog from "@/components/ui/Dialog";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Button from "@/components/ui/Button";
import DoneMessage from "@/components/ui/DoneMessage";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import RadioCard from "@/components/ui/RadioCard";
import Pressable from "@/components/ui/Pressable";
import api from "@/lib/api";
import { REPORT_CATEGORIES, reportCategoryKey } from "@/lib/report-categories";
import { detailToMessage } from "@/lib/errors";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import { useAccountPrefillValue } from "@/lib/use-account-prefill";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";
import SHARED from "@/lib/server-constants.json";

const categoryId = (/** @type {string} */ c) => `business-report-${c}`;
const FIRST_ID = categoryId(REPORT_CATEGORIES[0]);
const LIMITS = SHARED.field_max.BusinessReportCreate;

const phone = (/** @type {import("react").ReactNode} */ chunks) => (
  <ExternalLink href="tel:*5400" dir="ltr" className="underline whitespace-nowrap">{chunks}</ExternalLink>
);

/** @param {{ producerId: string, onClose: () => void }} props */
export default function BusinessReportDialog({ producerId, onClose }) {
  const t = useTranslations("report");
  const tRoot = useTranslations();
  const tInfo = useTranslations("modals.report_info");
  const tNotice = useTranslations("privacy.collection_notice");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const tMissing = useTranslations("forms.missing");
  const [form, setForm, forgetForm] = useKeptDraft(`business-report:${producerId}`, { category: "", reason: "", email: "" });
  const { category, reason, email } = form;
  /** @param {(old: string) => string} change */
  const setEmail = (change) => setForm((old) => ({ ...old, email: change(old.email) }));
  useAccountPrefillValue(setEmail, "email");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const missing = useMissingFields([
    { id: FIRST_ID, problem: category === "" && tMissing("reason") },
    { id: "business-report-reason", problem: !reason.trim() && tMissing("details") },
    { id: "business-report-email", problem: email.trim() !== "" && !validateEmail(email) && tMissing("email_invalid") },
  ]);

  /** @param {any} e */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending || missing.stop()) return;
    const host = e.currentTarget;
    setSending(true);
    setError("");
    try {
      await api.post(`/producers/${producerId}/report`, {
        category,
        reason: reason.trim(),
        reporter_email: email.trim() || null,
      }, ...(await humanCheck("report", host)));
      forgetForm();
      setSent(true);
    } catch (/** @type {any} */ err) {
      setError(robotRefusal(err) || detailToMessage(err.response?.data?.detail) || t("error_generic"));
    } finally {
      setSending(false);
    }
  };

  const cancel = () => {
    forgetForm();
    onClose();
  };

  const safetyNote = category === "food_safety" && (
    <p className="text-sm text-text" data-testid="food-safety-note">{t.rich("food_safety_note", { phone })}</p>
  );

  return (
    <Dialog labelledBy="report-dialog-title" size="sm" mobileSheet onClose={onClose}>
      {sent ? (
        <DoneMessage
          heading="panel"
          title={t("success_title")}
          body={t("success_message")}
          primary={{ label: t("success_close"), onClick: onClose }}
        />
      ) : (
        <form noValidate onSubmit={handleSubmit} onPointerDown={() => startHumanCheck("report")} onChange={() => startHumanCheck("report")} className="space-y-4">
          <Heading level={2} size={3} id="report-dialog-title">{t("form_heading")}</Heading>
          <fieldset className="space-y-2" aria-describedby={missing.of(FIRST_ID) ? "business-report-category-error" : undefined}>
            <legend className="mb-2 text-sm font-medium text-text">{t("category_question")}</legend>
            {REPORT_CATEGORIES.map((c) => (
              <RadioCard
                key={c}
                id={categoryId(c)}
                name="business-report-category"
                value={c}
                label={tRoot(reportCategoryKey(c))}
                checked={category === c}
                onPick={() => setForm((old) => ({ ...old, category: c }))}
              />
            ))}
            {missing.of(FIRST_ID) && (
              <InlineMessage size="xs" id="business-report-category-error">{missing.of(FIRST_ID)}</InlineMessage>
            )}
          </fieldset>
          <div aria-live="polite">{safetyNote}</div>
          <Textarea
            id="business-report-reason"
            error={missing.of("business-report-reason")}
            label={t("details_label")}
            required
            {...serverTextLimit(LIMITS.reason)}
            rows={3}
            value={reason}
            onChange={(/** @type {any} */ e) => setForm((old) => ({ ...old, reason: e.target.value }))}
            className="text-start resize-none"
          />
          <Input
            size="sm"
            id="business-report-email"
            error={missing.of("business-report-email")}
            type="email"
            label={tInfo("email_label")}
            autoComplete="email"
            maxLength={LIMITS.reporter_email}
            value={email}
            onChange={(/** @type {any} */ e) => setEmail(() => e.target.value)}
            className="text-start"
          />
          <CollectionNotice message={tNotice("report")} linkLabel={tPrivacyLink("privacy_link")} testId="business-report-collection-notice" />
          {error && <InlineMessage>{error}</InlineMessage>}
          <div className="flex flex-wrap gap-3">
            <Button variant="danger" size="md" type="submit" loading={sending}>{t("submit")}</Button>
            <Pressable type="button" onClick={cancel} className="text-muted hover:text-text min-h-touch min-w-touch">
              {t("cancel")}
            </Pressable>
          </div>
        </form>
      )}
    </Dialog>
  );
}
