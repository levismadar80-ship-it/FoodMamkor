// @ts-check
"use client";

import { serverTextLimit } from "@/lib/server-text-limit";
import { Fragment, useState } from "react";
import dynamic from "next/dynamic";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { useTranslations } from "next-intl";
import { useOptionalAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import DoneMessage from "@/components/ui/DoneMessage";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";
import { optionalChunk } from "@/lib/optional-chunk";
import { usePreviewMode } from "@/lib/preview-mode";
import SHARED from "@/lib/server-constants.json";
import { DotFact } from "@/components/ui/DotFacts";

const BusinessReportDialog = dynamic(optionalChunk(() => import("@/components/BusinessReportDialog"), "BusinessReportDialog"), { ssr: false });

// MEH-2999: `quiet` = the business page's fine-print row — same small grey
// underlined link as its neighbours, led by a « · » separator. The red trigger
// stood out as the loudest thing in the page's fine print.
// MEH-4182: `kind` + `itemId` report one item of the business (recipe,
// experience, event, group_buy) instead of the business: POST
// /reports/{kind}/{itemId}, its own trigger label, always the quiet look and
// no separator (it stands alone at the end of the item's page, as Airbnb's
// and Eventbrite's «report this listing / event» do).
// MEH-1266, 27/12/2026: a business is reported by anyone, in its own dialog
// (BusinessReportDialog, loaded on the press); an item only by a signed-in visitor.
/**
 * @param {{ producerId?: string, quiet?: boolean, kind?: "recipe" | "experience" | "event" | "group_buy", itemId?: string, className?: string }} props
 */
export default function ReportButton({ producerId, quiet = false, kind, itemId, className = "" }) {
  const t = useTranslations("report");
  const tMissing = useTranslations("forms.missing");
  const user = useOptionalAuth()?.user;
  const preview = usePreviewMode();
  const [showModal, setShowModal] = useState(false);
  const [reason, setReason] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);


  // A hidden page has nobody to report it: the server answers a guest 404 there.
  if (!user && (kind || preview)) return null;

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
      await api.post(`/reports/${kind}/${itemId}`, { reason });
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
  // One fact of the fine-print row; it is its own, as it may render nothing.
  const Shell = quiet && !kind ? DotFact : Fragment;

  return (
    <>
      <Shell>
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
      </Shell>

      {showModal && !kind && producerId && (
        <BusinessReportDialog producerId={producerId} onClose={() => setShowModal(false)} />
      )}
      {showModal && kind && (
        <Dialog labelledBy="report-dialog-title" mobileSheet onClose={close}>
            {submitted ? (
              <DoneMessage
                heading="panel"
                title={t("success_title")}
                body={t("success_message")}
                primary={{ label: t("success_close"), onClick: close }}
              />
            ) : (
              <form onSubmit={handleSubmit}>
                <Heading level={3} size={3} id="report-dialog-title" className="mb-4">{label}</Heading>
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
                <div className="flex flex-wrap gap-3">
                  <Button variant="danger" size="md" type="submit" loading={sending}>
                    {t("submit")}
                  </Button>
                  <Pressable
                    type="button"
                    onClick={close}
                    className="text-muted hover:text-text"
                  >
                    {t("cancel")}
                  </Pressable>
                </div>
              </form>
            )}
        </Dialog>
      )}
    </>
  );
}
