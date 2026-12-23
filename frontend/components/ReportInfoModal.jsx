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
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import Dialog from "@/components/ui/Dialog";
import { useAccountPrefillValue } from "@/lib/use-account-prefill";
import Pressable from "@/components/ui/Pressable";
import SHARED from "@/lib/server-constants.json";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";

export default function ReportInfoModal({ open, onClose, producerSlug }) {
  const t = useTranslations("modals.report_info");
  const tMissing = useTranslations("forms.missing");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  // MEH-3112: a signed-in visitor's own email, still editable.
  const refillEmail = useAccountPrefillValue(setEmail, "email");
  const [loading, setLoading] = useState(false);

  const missing = useMissingFields([
    { id: "report-info-message", problem: !message.trim() && tMissing("report") },
    { id: "report-info-email", problem: email.trim() !== "" && !validateEmail(email) && tMissing("email_invalid") },
  ]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (missing.stop() || !producerSlug) return;
    setLoading(true);
    try {
      await api.post("/reports/producer-info", {
        producer_slug: producerSlug,
        message: message.trim(),
        reporter_email: email.trim() || null,
      });
      showToast.success(t("toasts.success"), { duration: 4000 });
      setMessage("");
      setEmail("");
      refillEmail();
      onClose();
    } catch {
      showToast.error(t("toasts.error"));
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
    <Dialog labelledBy="report-info-title" size="sm" onClose={onClose}>
        <h2
          id="report-info-title"
          className="font-headline-md text-lg font-bold text-text mb-4"
        >
          {t("title")}
        </h2>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <Textarea
            id="report-info-message"
            error={missing.of("report-info-message")}
            autoFocus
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

          <div className="flex gap-3 pt-1">
            <Button
              type="submit"
              disabled={loading}
              variant="primary" size="sm" className="flex-1"
            >
              {loading ? t("submit_loading") : t("submit")}
            </Button>
            <Pressable
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md text-sm text-fg-muted hover:text-text border transition"
            >
              {t("close")}
            </Pressable>
          </div>
        </form>
    </Dialog>
  );
}
