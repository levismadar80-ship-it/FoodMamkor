// @ts-check
"use client";

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import dynamic from "next/dynamic";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { useTranslations } from "next-intl";
import { useOptionalAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import DoneMessage from "@/components/ui/DoneMessage";
import Textarea from "@/components/ui/Textarea";
import RadioCard from "@/components/ui/RadioCard";
import ModalSendRow from "@/components/ModalSendRow";
import Pressable from "@/components/ui/Pressable";
import { optionalChunk } from "@/lib/optional-chunk";
import { usePreviewMode } from "@/lib/preview-mode";
import SHARED from "@/lib/server-form-constants.json";

const BusinessReportDialog = dynamic(optionalChunk(() => import("@/components/BusinessReportDialog"), "BusinessReportDialog"), { ssr: false });

// MEH-2999: `quiet` = the business page's fine-print row — same small grey
// underlined link as its neighbours. The red trigger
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
  const tInfo = useTranslations("modals.report_info");
  const tMissing = useTranslations("forms.missing");
  const user = useOptionalAuth()?.user;
  const preview = usePreviewMode();
  const [showModal, setShowModal] = useState(false);
  const [reason, setReason] = useState("");
  const [cat, setCat] = useState("");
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

  return (
    <>
      <Pressable
        type="button"
        onClick={() => setShowModal(true)}
        data-testid={kind ? `report-${kind}` : undefined}
        className={`${
          isQuiet
            ? "tap-area text-xs text-fg-muted text-link hover:text-text transition"
            : "text-sm text-error hover:text-danger-700 transition flex items-center gap-1"
        } ${className}`.trim()}
      >
        {label}
      </Pressable>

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
                <fieldset className="space-y-2 mb-4">
                  <legend className="mb-2 text-sm font-medium text-text">{t("category_question")}</legend>
                  {[["misleading","המידע לא נכון או מטעה"],["food_safety",t("category_food_safety")],["other",t("category_other")]].map(([c,l]) => (
                    <RadioCard key={c} id={`item-report-${c}`} name="item-report-category" value={c} label={l} checked={cat === c} onPick={() => setCat(c)} />
                  ))}
                </fieldset>
                <Textarea inline size="sm" rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t("details_label")}
                  aria-labelledby="report-dialog-title"
                  className="w-full mb-3 resize-none h-24"
                  {...serverTextLimit(SHARED.field_max.ReportCreate.reason)}
                  required
                />
                {error && <InlineMessage className="mb-3">{error}</InlineMessage>}
                <ModalSendRow t={tInfo} submitLabel={t("submit")} loading={sending} onClose={close} />
              </form>
            )}
        </Dialog>
      )}
    </>
  );
}
