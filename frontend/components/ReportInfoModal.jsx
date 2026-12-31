// @ts-check
"use client";

/**
 * ReportInfoModal — "מצאתן טעות בפרטים?" (MEH-1443)
 *
 * A discreet report form mounted from the producer page ContactCard. On
 * submit it POSTs {producer_slug, message, reporter_email?} to the
 * email-only backend endpoint (v1 — no persistence) and shows a success
 * toast. Mirrors CategoryRequestModal.jsx: controlled open/close, Escape +
 * backdrop close, focus return, RTL panel, showToast idiom (MEH-1245/685).
 *
 * Scope: additive. The only producer-page change is the link that opens
 * this + the mount — the ContactCard contact block itself is untouched.
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { showToast } from "@/lib/toast";
import api from "@/lib/api";
import { refusalText } from "@/lib/errors";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import ModalSendRow from "@/components/ModalSendRow";
import Input from "@/components/ui/Input";
import Heading from "@/components/ui/Heading";
import Textarea from "@/components/ui/Textarea";
import Dialog from "@/components/ui/Dialog";
import { useAccountPrefillValue } from "@/lib/use-account-prefill";
import SHARED from "@/lib/server-constants.json";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";
import RequiredNote from "@/components/ui/RequiredNote";

export default function ReportInfoModal({ open, onClose, producerSlug }) {
  const t = useTranslations("modals.report_info");
  const tMissing = useTranslations("forms.missing");
  // Kept while the window is closed: the page draws it only while it is open.
  const [message, setMessage, forgetMessage] = useKeptDraft(`report-info:${producerSlug}`, "");
  const [email, setEmail, forgetEmail] = useKeptDraft(`report-info-email:${producerSlug}`, "");
  // MEH-3112: a signed-in visitor's own email, still editable.
  useAccountPrefillValue(setEmail, "email");
  const [loading, setLoading] = useState(false);

  const badEmail = email.trim() !== "" && !validateEmail(email);
  const missing = useMissingFields([
    { id: "report-info-message", problem: !message.trim() && tMissing("report") },
    { id: "report-info-email", problem: badEmail && tMissing("email_invalid") },
  ], { open });

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (missing.stop() || !producerSlug) return;
    const host = e.currentTarget;
    setLoading(true);
    try {
      await api.post("/reports/producer-info", {
        producer_slug: producerSlug,
        message: message.trim(),
        reporter_email: email.trim() || null,
      }, ...(await humanCheck("report", host)));
      showToast.success(t("toasts.success"), { duration: 4000 });
      forgetMessage();
      forgetEmail();
      onClose();
    } catch (err) {
      showToast.error(refusalText(err) || robotRefusal(err) || t("toasts.error"));
    } finally {
      setLoading(false);
    }
  };

  // MEH-2039: role="dialog" + aria-modal moved from the OVERLAY onto the inner
  // panel. The overlay is `fixed inset-0` and is the backdrop, so with the role
  // on it the entire page sat inside the dialog's boundary and the close control
  // was not a descendant of the modal container (MDN). Backdrop click-to-close is
  // unchanged — it still fires on the wrapper, and the
  // `e.target === e.currentTarget` guard still separates a backdrop click from a
  // click inside the panel. role="presentation" marks the wrapper non-semantic,
  // matching LoginPromptModal.jsx:87.
  return (
    <Dialog labelledBy="report-info-title" size="sm" mobileSheet onClose={onClose}>
        <Heading level={2} size={3}
          id="report-info-title"
          className="mb-4"
        >
          {t("title")}
        </Heading>

        <form noValidate onSubmit={handleSubmit} onChange={() => startHumanCheck("report")} className="space-y-4">
          <RequiredNote />
          <Textarea
            id="report-info-message"
            error={missing.of("report-info-message")}
            data-autofocus
            required
            {...serverTextLimit(SHARED.field_max.ProducerInfoReportCreate.message)}
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t("placeholder")}
            aria-labelledby="report-info-title"
            className="text-start resize-none"
          />

          <Input
            size="sm"
            id="report-info-email"
            error={missing.of("report-info-email")}
            type="email"
            label={t("email_label")}
            autoComplete="email"
            maxLength={SHARED.field_max.ProducerInfoReportCreate.reporter_email}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="text-start"
          />

          <ModalSendRow t={t} loading={loading} onClose={onClose} />
        </form>
    </Dialog>
  );
}
