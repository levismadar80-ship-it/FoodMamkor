// @ts-check
"use client";

/**
 * Module:   SupportContactSheet
 * Purpose:  The one «צרו קשר» sheet for business owners: WhatsApp · email ·
 *           form, in that order, wherever the dashboard offers to reach the
 *           team (help row, rejected / inactive banners, welcome card).
 *           The form row opens /contact with the business topic preselected.
 * History:  MEH-1355 (StatusSupportModal in dashboard/page.js) · MEH-3720
 *           (moved here, form row added — one contact pattern site-wide).
 */

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { ChatText, EnvelopeSimple, WhatsappLogo } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import useBackCloses from "@/lib/use-back-closes";
import { env } from "@/lib/env";
import { CONTACT_EMAIL } from "@/lib/env.client";
import { getWhatsAppChatHref } from "@/lib/utils";
import ExternalLink from "@/components/ui/ExternalLink";
import HoursText from "@/components/HoursText";
import EmailAddress from "@/components/ui/EmailAddress";
import Pressable from "@/components/ui/Pressable";

const ROW =
  "flex min-h-16 items-center gap-3 rounded-lg border border-border px-4 py-3 hover:bg-green-50 transition";

/** @param {{ onClose: () => void }} props */
export default function SupportContactSheet({ onClose }) {
  const t = useTranslations("dashboard.producer.status.support");
  const dialogRef = useRef(null);
  useDialogFocus(dialogRef, true);
  useDialogEscape(true, onClose);
  useBackCloses(true, onClose); // MEH-4467: the phone's Back closes the sheet
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- backdrop-click dismiss; Escape (useDialogEscape) and the close button are the keyboard path
    <div
      ref={dialogRef}
      className="fixed inset-0 z-modal flex items-end sm:items-center justify-center bg-black/40 enter-scrim px-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("section_aria")}
      data-testid="support-contact-sheet"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="vv-pin enter-sheet sm:enter-dialog bg-surface rounded-t-xl sm:rounded-xl w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 space-y-4">
        <h2 className="font-semibold text-text text-lg">{t("heading")}</h2>
        <p className="text-sm text-fg-muted">{t("body")}</p>
        <ExternalLink
          href={getWhatsAppChatHref(env.NEXT_PUBLIC_SUPPORT_PHONE || "972500000000")}
          newTab
          data-testid="support-whatsapp"
          className={ROW}
        >
          <WhatsappLogo size={24} weight="fill" className="text-[#25D366] shrink-0" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium">{t("whatsapp_label")}</p>
            <p className="text-xs text-fg-muted"><HoursText text={t("whatsapp_hours")} /></p>
          </div>
        </ExternalLink>
        <ExternalLink href={`mailto:${CONTACT_EMAIL}`} data-testid="support-email" className={ROW}>
          <EnvelopeSimple size={24} className="text-primary shrink-0" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium">{t("email_label")}</p>
            <p className="text-xs text-fg-muted">
              <EmailAddress email={CONTACT_EMAIL} />
            </p>
          </div>
        </ExternalLink>
        <LocaleLink href="/contact?topic=business" data-testid="support-form" className={ROW}>
          <ChatText size={24} className="text-primary shrink-0" aria-hidden="true" />
          <p className="text-sm font-medium">{t("form_label")}</p>
        </LocaleLink>
        <Pressable
          type="button"
          onClick={onClose}
          className="min-h-touch md:min-h-0 w-full py-2.5 rounded-md text-sm font-medium text-fg-muted hover:text-text transition"
        >
          {t("close_cta")}
        </Pressable>
      </div>
    </div>
  );
}
