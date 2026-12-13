// @ts-check
"use client";

/**
 * Module:   PresenceActions
 * Purpose:  The two ways out of the presence check result besides signup
 *           (MEH-4407 v2, Sapir 13/12): «נבנה לכם את העמוד» — a WhatsApp
 *           message to Mehamakor with the score and the missing items
 *           already written — and sharing the result as a link whose
 *           preview image shows the score (/join/check/s/<score>).
 * Touches:  PostHog only (`presence_check_help`, score and band).
 * Does NOT: send anything itself (WhatsApp opens with the text; the owner
 *           presses send), store the answers, or score (lib/presence-check.js).
 * Related:  components/join/PresenceResult.jsx (renders this) ·
 *           app/[locale]/join/check/s/[score]/page.js (the shared link) ·
 *           app/og/presence/[file]/route.js (its preview image).
 * History:  MEH-4407 v2 (creation).
 */

import { useLocale, useTranslations } from "next-intl";
import { ArrowCounterClockwise, ChatCircleDots, WhatsappLogo } from "@phosphor-icons/react";
import Button, { buttonLook } from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import { env } from "@/lib/env";
import { trackEvent } from "@/lib/analytics";
import { getWhatsAppHref } from "@/lib/utils";
import { getPathname } from "@/i18n/navigation";

// REUSES: components/SupportContactSheet.jsx:49 — the support line and its fallback.
const SUPPORT_PHONE = env.NEXT_PUBLIC_SUPPORT_PHONE || "972500000000";

/**
 * The path of the shared result for a score: its preview image carries the
 * score. Through the router, so /he gets no prefix (localePrefix "as-needed")
 * and a crawler fetches the final URL, not a redirect.
 */
function sharePath(locale, score) {
  return getPathname({ href: `/join/check/s/${score}`, locale });
}

/**
 * @param {{ score: number, band: string, gaps: { question: string }[], onRestart: () => void }} props
 */
export default function PresenceActions({ score, band, gaps, onRestart }) {
  const t = useTranslations("presence_check.result");
  const tc = useTranslations("presence_check");
  const locale = useLocale();
  const missing = gaps.length
    ? t("help.missing", { items: gaps.map((g) => t(`short.${g.question}`)).join(", ") })
    : "";
  const helpText = [t("help.text", { score }), missing, t("help.ask")].filter(Boolean).join(" ");

  // REUSES: components/ShareMessageActions.jsx:38 — wa.me in a new window, no prefilled number.
  const share = () => {
    const url = `${window.location.origin}${sharePath(locale, score)}`;
    window.open(getWhatsAppHref("", `${t("share_text", { score })} ${url}`), "_blank", "noopener,noreferrer");
  };

  return (
    <>
      <section className="mt-8 rounded-lg border border-border bg-surface-card px-5 py-6 text-center" data-testid="presence-help">
        <ChatCircleDots size={32} className="mx-auto mb-2 text-primary" aria-hidden="true" />
        <Heading level={2} className="mb-2">{t("help.heading")}</Heading>
        <p className="mx-auto mb-5 max-w-md leading-relaxed text-fg-muted">{t("help.body")}</p>
        <ExternalLink
          href={getWhatsAppHref(SUPPORT_PHONE, helpText)}
          newTab
          className={`${buttonLook("outlined", "lg")} w-full sm:w-auto`}
          onClick={() => trackEvent("presence_check_help", { score, band })}
          data-testid="presence-help-whatsapp"
        >
          <WhatsappLogo size={20} aria-hidden="true" />
          {t("help.button")}
        </ExternalLink>
      </section>

      <div className="mt-8 flex flex-col items-center gap-2">
        <Button variant="ghost" onClick={share} leadingIcon={<WhatsappLogo size={20} aria-hidden="true" />} data-testid="presence-share">
          {t("share")}
        </Button>
        <Button variant="text" onClick={onRestart} leadingIcon={<ArrowCounterClockwise size={18} aria-hidden="true" />} data-testid="presence-restart">
          {tc("restart")}
        </Button>
        <p className="mt-4 max-w-md text-center text-xs text-fg-muted">{t("note")}</p>
      </div>
    </>
  );
}
