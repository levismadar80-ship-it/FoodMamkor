// @ts-check
"use client";

/**
 * Module:   PresenceActions
 * Purpose:  What an owner can do from the presence check result. The one
 *           place to act, `PresenceSignup`: open a shop, or in the same card
 *           (MEH-4407 v2, Sapir 13/12) the /join draft offer «אין זמן למלא
 *           טפסים? נפתח לכם חנות אונליין», the same copy and the same request form
 *           (/recommend?mine=1, Sapir 13/12: one place, not a WhatsApp link
 *           of its own) — and sharing the result as a link whose preview
 *           image shows the score (/join/check/s/<score>).
 * Touches:  PostHog only (`presence_check_cta`, `presence_check_help`: score
 *           and band).
 * Does NOT: send anything itself, store the answers, or score
 *           (lib/presence-check.js).
 * Related:  components/join/PresenceResult.jsx (renders this) ·
 *           app/[locale]/join/check/s/[score]/page.js (the shared link) ·
 *           app/og/presence/[file]/route.js (its preview image).
 * History:  MEH-4407 v2 (creation); 23/12: signup and the draft offer are one
 *           card, two ways to the same site.
 */

import { useLocale, useTranslations } from "next-intl";
import { ArrowCounterClockwise, WhatsappLogo } from "@phosphor-icons/react";
import Button, { buttonLook } from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import Heading from "@/components/ui/Heading";
import { trackEvent } from "@/lib/analytics";
import { getWhatsAppHref } from "@/lib/utils";
import { getPathname, Link } from "@/i18n/navigation";
import JoinLink from "@/components/join/JoinLink"; // MEH-4467
import { DASHBOARD_GAPS } from "@/lib/presence-saved";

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

/** @param {{ score: number, band: string, gaps: { question: string }[] }} props */
export function PresenceSignup({ score, band, gaps }) {
  const t = useTranslations("presence_check.result");
  const tj = useTranslations("join.draft");
  const tf = useTranslations("nav.footer");
  return (
    <section className={`${surfaceLook("line", "card", "strong")} mt-12 overflow-hidden text-center`} data-testid="presence-cta-band">
      <div className="bg-primary px-5 py-8 text-white">
        <Heading level={2} className="mb-3 !text-white">{t(gaps.length === 0 ? "cta_heading_full" : "cta_heading")}</Heading>
        <p className="mx-auto mb-6 max-w-md leading-relaxed text-white/90">{t("cta_body")}</p>
        <JoinLink
          href="/register/producer"
          placement="presence-check"
          className={`${buttonLook("secondary", "lg")} w-full bg-surface-card hover:!bg-background active:!bg-background-alt sm:w-auto`}
          onClick={() => trackEvent("presence_check_cta", { score, band })}
          data-testid="presence-cta"
        >
          {t("cta")}
        </JoinLink>
        {gaps.some((g) => DASHBOARD_GAPS.includes(g.question)) && <p className="mx-auto mt-3 max-w-md text-sm text-white/90" data-testid="presence-kept">{t("kept")}</p>}
        <p className="mt-4"><Link href="/join/tools" className="tap-area text-sm text-white text-link" data-testid="presence-tools-link">{tf("tools")}</Link></p>
      </div>
      {/* The /join draft card, word for word: one way to ask for a site, one form. */}
      <div className="bg-surface-card px-5 py-6" data-testid="presence-help">
        <Heading level={3} className="mb-2">{tj("title")}</Heading>
        <p className="mx-auto mb-4 max-w-md text-sm leading-relaxed text-fg-muted">{tj("body")}</p>
        <Link
          href={DRAFT_REQUEST}
          className={buttonLook("outlined")}
          onClick={() => trackEvent("presence_check_help", { score, band })}
          data-testid="presence-help-request"
        >
          {tj("cta_own")}
        </Link>
      </div>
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
    <div className="mt-6 text-center">
      <div className="flex flex-wrap items-center justify-center gap-x-4">
        <Button variant="text" onClick={share} leadingIcon={<WhatsappLogo size={18} aria-hidden="true" />} data-testid="presence-share">
          {t("share")}
        </Button>
        <Button variant="text" onClick={onRestart} leadingIcon={<ArrowCounterClockwise size={18} aria-hidden="true" />} data-testid="presence-restart">
          {tc("restart")}
        </Button>
      </div>
      <p className="mx-auto mt-2 max-w-md text-xs text-fg-muted">{t("note")}</p>
    </div>
  );
}
