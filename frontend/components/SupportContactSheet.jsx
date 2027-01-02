// @ts-check
"use client";

/**
 * Module:   SupportContactSheet
 * Purpose:  The one «צרו קשר» sheet for business owners: the assistant ·
 *           guides · WhatsApp · email · form, in that order (the ones that
 *           answer at once come first), wherever the dashboard offers to
 *           reach the team (help row, rejected / inactive banners, welcome card).
 *           The form row opens /contact with the business topic preselected.
 * History:  MEH-1355 (StatusSupportModal in dashboard/page.js) · MEH-3720
 *           (moved here, form row added — one contact pattern site-wide).
 */

import { useTranslations } from "next-intl";
import { BookOpenText, ChatText, EnvelopeSimple, Sparkle, WhatsappLogo } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import { CONTACT_EMAIL } from "@/lib/env.client";
import { supportChatHref } from "@/lib/support-chat";
import { openOwnerAssistant } from "@/lib/owner-page-updated";
import { GUIDES_INDEX_PATH } from "@/lib/owner-guides";
import ExternalLink from "@/components/ui/ExternalLink";
import { surfaceLook } from "@/components/ui/surface-look";
import Heading from "@/components/ui/Heading";
import HoursText from "@/components/HoursText";
import EmailAddress from "@/components/ui/EmailAddress";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";

const ROW =
  `${surfaceLook("line", "card")} flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-green-50 transition`;

/** `canAsk`: the dashboard assistant is on this page (an owner with a business).
 * @param {{ onClose: () => void, canAsk?: boolean }} props */
export default function SupportContactSheet({ onClose, canAsk = false }) {
  const t = useTranslations("dashboard.producer.status.support");
  const tAssistant = useTranslations("owner_assistant");
  const tGuides = useTranslations("dashboard.producer.guides");
  const chatHref = supportChatHref();
  return (
    <Dialog onClose={onClose} label={t("section_aria")} size="sm" mobileSheet className="space-y-4" testId="support-contact-sheet">
      <Heading level={2} size={3}>{t("heading")}</Heading>
      <p className="text-sm text-fg-muted">{t("body")}</p>
      {canAsk && (
        <Pressable
          type="button"
          data-testid="support-assistant"
          className={`${ROW} w-full text-start`}
          // The sheet closes first, so its focus trap has let go.
          onClick={() => { onClose(); requestAnimationFrame(() => openOwnerAssistant()); }}
        >
          <Sparkle size={24} className="text-primary shrink-0" aria-hidden="true" />
          <span>
            <span className="block text-sm font-medium">{tAssistant("title")}</span>
            <span className="block text-xs text-fg-muted">{t("assistant_hint")}</span>
          </span>
        </Pressable>
      )}
      <LocaleLink href={GUIDES_INDEX_PATH} data-testid="support-guides" className={ROW}>
        <BookOpenText size={24} className="text-primary shrink-0" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium">{tGuides("heading")}</p>
          <p className="text-xs text-fg-muted">{t("guides_hint")}</p>
        </div>
      </LocaleLink>
      {chatHref && <ExternalLink
        href={chatHref}
        newTab
        data-testid="support-whatsapp"
        className={ROW}
      >
        <WhatsappLogo size={24} weight="fill" className="text-[#25D366] shrink-0" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium">{t("whatsapp_label")}</p>
          <p className="text-xs text-fg-muted"><HoursText text={t("whatsapp_hours")} /></p>
        </div>
      </ExternalLink>}
      <ExternalLink href={`mailto:${CONTACT_EMAIL}`} data-testid="support-email" className={ROW}>
        <EnvelopeSimple size={24} className="text-primary shrink-0" aria-hidden="true" />
        <div className="min-w-0 [overflow-wrap:anywhere]">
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
    </Dialog>
  );
}
