// @ts-check
"use client";

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import dynamic from "next/dynamic";
import Dialog from "@/components/ui/Dialog";
import WindowHead from "@/components/ui/WindowHead";
import InlineMessage from "@/components/ui/InlineMessage";
import { useTranslations } from "next-intl";
import { useOptionalAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import DoneMessage from "@/components/ui/DoneMessage";
import Textarea from "@/components/ui/Textarea";
import RadioCard from "@/components/ui/RadioCard";
import ModalSendRow from "@/components/ModalSendRow";
import FoodSafetyNote from "@/components/FoodSafetyNote";
import { reportCategoryKey } from "@/lib/report-categories";
import { useMissingFields } from "@/lib/use-missing-fields";
import Pressable from "@/components/ui/Pressable";
import { optionalChunk } from "@/lib/optional-chunk";
import { usePreviewMode } from "@/lib/preview-mode";
import SHARED from "@/lib/server-form-constants.json";

const BusinessReportDialog = dynamic(optionalChunk(() => import("@/components/BusinessReportDialog"), "BusinessReportDialog"), { ssr: false });

// What can be wrong with one item, and its words (Sapir 1/1/2027, MEH-4821).
// «order» is a business's alone: an item has no order of its own.
const ITEM_CATEGORIES = ["misleading", "food_safety", "other"];
const FIRST_ID = `item-report-${ITEM_CATEGORIES[0]}`;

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
  const tRoot = useTranslations();
  const tInfo = useTranslations("modals.report_info");
  const tMissing = useTranslations("forms.missing");
  const user = useOptionalAuth()?.user;
  const preview = usePreviewMode();
  const [showModal, setShowModal] = useState(false);
  const [reason, setReason] = useState("");
  const [category, setCategory] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const missing = useMissingFields([
    { id: FIRST_ID, problem: category === "" && tMissing("reason") },
    { id: "item-report-reason", problem: !reason.trim() && tMissing("details") },
  ], { open: showModal });

  // A hidden page has nobody to report it: the server answers a guest 404 there.
  if (!user && (kind || preview)) return null;

  // Any way out of the thank-you (the button, Escape, the backdrop) leaves an
  // empty form for the next report; an unsent text is kept.
  const close = () => {
    setShowModal(false);
    if (!submitted) return;
    setSubmitted(false);
    setReason("");
    setCategory("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending || missing.stop()) return;
    setSending(true);
    setError("");
    try {
      await api.post(`/reports/${kind}/${itemId}`, { category, reason });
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
              <form onSubmit={handleSubmit} noValidate>
                <WindowHead id="report-dialog-title" title={label} onClose={close} closeLabel={t("success_close")} closeTestId="report-item-close" className="mb-4" />
                <fieldset className="mb-4 space-y-2" aria-describedby={missing.of(FIRST_ID) ? "item-report-category-error" : undefined}>
                  <legend className="mb-2 text-sm font-medium text-text">{t("category_question")}</legend>
                  {ITEM_CATEGORIES.map((value) => (
                    <RadioCard key={value} id={`item-report-${value}`} name="item-report-category" value={value} label={tRoot(reportCategoryKey(value, kind))} checked={category === value} onPick={setCategory} />
                  ))}
                  {missing.of(FIRST_ID) && <InlineMessage size="xs" id="item-report-category-error">{missing.of(FIRST_ID)}</InlineMessage>}
                </fieldset>
                <div className="mb-3 space-y-3">
                <FoodSafetyNote category={category} />
                <Textarea size="sm" rows={3}
                  id="item-report-reason"
                  error={missing.of("item-report-reason")}
                  label={t("details_label")}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="resize-none"
                  {...serverTextLimit(SHARED.field_max.ReportCreate.reason)}
                  required
                />
                {error && <InlineMessage>{error}</InlineMessage>}
                </div>
                <ModalSendRow t={tInfo} submitLabel={t("submit")} loading={sending} />
              </form>
            )}
        </Dialog>
      )}
    </>
  );
}
