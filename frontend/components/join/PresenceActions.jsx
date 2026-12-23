// @ts-check
"use client";

/**
 * Module:   PresenceActions
 * Purpose:  The two ways out of the presence check result besides signup
 *           (MEH-4407 v2, Sapir 13/12): the /join draft card «אין זמן למלא
 *           טפסים? נפתח לכם חנות אונליין», the same copy and the same request form
 *           (/recommend?mine=1, Sapir 13/12: one place, not a WhatsApp link
 *           of its own) — and sharing the result as a link whose preview
 *           image shows the score (/join/check/s/<score>).
 * Touches:  PostHog only (`presence_check_help`, score and band).
 * Does NOT: send anything itself, store the answers, or score
 *           (lib/presence-check.js).
 * Related:  components/join/PresenceResult.jsx (renders this) ·
 *           app/[locale]/join/check/s/[score]/page.js (the shared link) ·
 *           app/og/presence/[file]/route.js (its preview image).
 * History:  MEH-4407 v2 (creation).
 */

import { useLocale, useTranslations } from "next-intl";
import { ArrowCounterClockwise, PencilSimple, WhatsappLogo } from "@phosphor-icons/react";
import Button, { buttonLook } from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import { trackEvent } from "@/lib/analytics";
import { getWhatsAppHref } from "@/lib/utils";
import { getPathname, Link } from "@/i18n/navigation";

// REUSES: app/[locale]/join/page.js:211 — the draft card's request form.
const DRAFT_REQUEST = { pathname: "/recommend", query: { mine: "1" } };

/**
 * The path of the shared result for a score: its preview image carries the
 * score. Through the router, so /he gets no prefix (localePrefix "as-needed")
 * and a crawler fetches the final URL, not a redirect.
 */
function sharePath(locale, score) {
  return getPathname({ href: `/join/check/s/${score}`, locale });
}

/**
 * The /join draft card, word for word: one way to ask for a page, one form.
 * Right after the gaps (23/12): a page we prepare is what most businesses in the
 * leads sheet said yes to, so it comes before the signup band, not after it.
 * @param {{ score: number, band: string }} props
 */
export function PresenceDraftOffer({ score, band }) {
  const tj = useTranslations("join.draft");
  return (
    <section className="mt-8 rounded-lg border border-border bg-surface-card px-5 py-6 text-center" data-testid="presence-help">
      <PencilSimple size={32} className="mx-auto mb-2 text-primary" aria-hidden="true" />
      <Heading level={2} className="mb-2">{tj("title")}</Heading>
      <p className="mx-auto mb-5 max-w-md leading-relaxed text-fg-muted">{tj("body")}</p>
      <Link
        href={DRAFT_REQUEST}
        className={`${buttonLook("outlined", "lg")} w-full sm:w-auto`}
        onClick={() => trackEvent("presence_check_help", { score, band })}
        data-testid="presence-help-request"
      >
        {tj("cta_own")}
      </Link>
    </section>
  );
}

/**
 * @param {{ score: number, onRestart: () => void }} props
 */
export default function PresenceActions({ score, onRestart }) {
  const t = useTranslations("presence_check.result");
  const tc = useTranslations("presence_check");
  const locale = useLocale();

  // REUSES: components/ShareMessageActions.jsx:38 — wa.me in a new window, no prefilled number.
  const share = () => {
    const url = `${window.location.origin}${sharePath(locale, score)}`;
    window.open(getWhatsAppHref("", `${t("share_text", { score })} ${url}`), "_blank", "noopener,noreferrer");
  };

  return (
    <div className="mt-8 flex flex-col items-center gap-2">
      <Button variant="ghost" onClick={share} leadingIcon={<WhatsappLogo size={20} aria-hidden="true" />} data-testid="presence-share">
        {t("share")}
      </Button>
      <Button variant="text" onClick={onRestart} leadingIcon={<ArrowCounterClockwise size={18} aria-hidden="true" />} data-testid="presence-restart">
        {tc("restart")}
      </Button>
      <p className="mt-4 max-w-md text-center text-xs text-fg-muted">{t("note")}</p>
    </div>
  );
}
