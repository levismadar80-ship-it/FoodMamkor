// @ts-check
"use client";

/**
 * Module:   ShareMessageActions
 * Purpose:  «שליחה בוואטסאפ» + «העתקת ההודעה» under a ready message the
 *           business sends to her customers, with «הועתק» / an error line.
 * Touches:  the clipboard; opens wa.me with no number (WhatsApp asks her who
 *           to send it to: a chat, a group or her status).
 * Does NOT: write the message (the card above it does).
 * Related:  components/dashboard/orders/OrderWeekShareCard.jsx («מה יש
 *           השבוע»), components/producer/HandoverWeekShareCard.jsx («הימים
 *           הקרובים»).
 * History:  MEH-4573 (copyOnly, 10/12/2026); MEH-3931 (inside OrderWeekShareCard); MEH-4157 (moved here when
 *           a second card needed it, rule of two); MEH-4200 (`phone`: to one
 *           customer, after the business added her order); MEH-4432 (`phone`:
 *           the confirm link a business forwards to someone on its team,
 *           OrderDestinationForm.jsx).
 */

import { useTranslations } from "next-intl";
import { Copy, WhatsappLogo } from "@phosphor-icons/react";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import useCopied from "@/lib/use-copied";
import { getWhatsAppHref } from "@/lib/utils";

/** @param {{ text: string, testIdPrefix: string, phone?: string, copyOnly?: boolean, quiet?: boolean }} props
 *  copyOnly (MEH-4573): only «העתקה», for a text she pastes into a setting,
 *  not one she sends to anybody.
 *  quiet: both buttons outlined, for a message inside a form that has its own
 *  filled «שמירה» button. */
export default function ShareMessageActions({ text, testIdPrefix, phone = "", copyOnly = false, quiet = false }) {
  const t = useTranslations("dashboard.producer.share_message");
  // The line is about this text: a message that changed was not copied yet.
  const { copy, copiedKey, failedKey } = useCopied({ ms: null });
  const note = copiedKey === text ? "copied" : failedKey === text ? "copy_failed" : null;
  // A plain wa.me link with no number: WhatsApp asks her who to send it to.
  // MEH-4200: with `phone` (972…), straight to that customer's chat.
  const send = () => window.open(getWhatsAppHref(phone, text), "_blank", "noopener,noreferrer");
  return (
    <div className="space-y-2">
      <ActionRow>
        {!copyOnly && (
          <Button variant={quiet ? "outlined" : "primary"} size="sm" onClick={send} leadingIcon={<WhatsappLogo size={18} aria-hidden="true" />} data-testid={`${testIdPrefix}-whatsapp`}>
            {t("send")}
          </Button>
        )}
        <Button variant="outlined" size="sm" onClick={() => copy(text, text)} leadingIcon={<Copy size={18} aria-hidden="true" />} data-testid={`${testIdPrefix}-copy`}>
          {t("copy")}
        </Button>
      </ActionRow>
      {note && (
        <InlineMessage tone={note === "copied" ? "success" : "error"}>{t(note)}</InlineMessage>
      )}
    </div>
  );
}
