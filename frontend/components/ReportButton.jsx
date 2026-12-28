// @ts-check
"use client";

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import { useTranslations } from "next-intl";
import { useOptionalAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import DoneMessage from "@/components/ui/DoneMessage";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";
import SHARED from "@/lib/server-constants.json";

// MEH-2999: `quiet` = the business page's fine-print row — same small grey
// underlined link as its neighbours, led by a « · » separator. The red trigger
// stood out as the loudest thing in the page's fine print.
// MEH-4182: `kind` + `itemId` report one item of the business (recipe,
// experience, event, group_buy) instead of the business: POST
// /reports/{kind}/{itemId}, its own trigger label, always the quiet look and
// no separator (it stands alone at the end of the item's page, as Airbnb's
// and Eventbrite's «report this listing / event» do).
/**
 * @param {{ producerId?: string, quiet?: boolean, kind?: "recipe" | "experience" | "event" | "group_buy", itemId?: string, className?: string }} props
 */
export default function ReportButton({ producerId, quiet = false, kind, itemId, className = "" }) {
  const t = useTranslations("report");
  const tMissing = useTranslations("forms.missing");
  const user = useOptionalAuth()?.user;
  const [showModal, setShowModal] = useState(false);
  const [reason, setReason] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);


  if (!user) return null;

  // Any way out of the thank-you (the button, Escape, the backdrop) leaves an
  // empty form for the next report; an unsent text is kept.
  const close = () => {
    setShowModal(false);
    if (!submitted) return;
    setSubmitted(false);
    setReason("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending) return;
    if (!reason.trim()) return setError(tMissing("details"));
    setSending(true);
    setError("");
    try {
      if (kind) await api.post(`/reports/${kind}/${itemId}`, { reason });
      else await api.post(`/producers/${producerId}/report`, { reason });
      setSubmitted(true);
    } catch (err) {
      // MEH-959: detailToMessage collapses a 422 array detail to one string
      // so it never renders as a raw React child; no-op for string/absent.
      setError(detailToMessage(err.response?.data?.detail) || t("error_generic"));
    } finally {
      setSending(false);
    }
  };

  const label = kind ? t(`trigger_${kind}`) : t("trigger");
  const isQuiet = quiet || Boolean(kind);

  return (
    <>
      {quiet && !kind && <span aria-hidden="true" className="me-2">·</span>}
      <Pressable
        type="button"
        onClick={() => setShowModal(true)}
        data-testid={kind ? `report-${kind}` : undefined}
        className={`${
          isQuiet
            ? "tap-area text-xs text-fg-muted underline hover:text-text transition"
            : "text-sm text-error hover:text-danger-700 transition flex items-center gap-1"
        } ${className}`.trim()}
      >
        {label}
      </Pressable>

      {showModal && (
        <Dialog
          // Once sent, the «sent» message has its own heading.
          labelledBy={submitted ? undefined : "report-dialog-title"}
          title={submitted ? undefined : kind ? label : t("form_heading")}
          label={submitted ? t("success_title") : undefined}
          mobileSheet
          onClose={close}
        >
            {submitted ? (
              <DoneMessage
                heading="panel"
                title={t("success_title")}
                body={t("success_message")}
                primary={{ label: t("success_close"), onClick: close }}
              />
            ) : (
              <form onSubmit={handleSubmit}>
                <Textarea inline size="sm" rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t("reason_placeholder")}
                  aria-labelledby="report-dialog-title"
                  className="w-full mb-3 resize-none h-24"
                  {...serverTextLimit(SHARED.field_max.ReportCreate.reason)}
                  required
                />
                {error && <InlineMessage className="mb-3">{error}</InlineMessage>}
                <ActionRow>
                  <Button variant="danger" type="submit" loading={sending}>
                    {t("submit")}
                  </Button>
                  <Button type="button" variant="outlined" onClick={close}>
                    {t("cancel")}
                  </Button>
                </ActionRow>
              </form>
            )}
        </Dialog>
      )}
    </>
  );
}
