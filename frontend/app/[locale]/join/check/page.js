// @ts-check
import { setRequestLocale } from "next-intl/server";
import PresenceCheck from "@/components/join/PresenceCheck";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

/**
 * Module:   join/check/page
 * Purpose:  /join/check, the free presence check for food businesses
 *           (MEH-4407): eleven tap questions, a score out of 100 and, for
 *           every gap, what Mehamakor already has for free, ending in signup.
 * Touches:  nothing — the quiz runs in the browser (components/join/PresenceCheck.jsx).
 * Does NOT: look a business up anywhere. A Google lookup under a daily cap,
 *           and the website (AI readiness) scan, are later cards that feed
 *           the same check (Sapir 7/12).
 * Related:  lib/presence-check.js · docs/features/presence-check.md.
 *
 * Entry points: outreach messages and posts, and since MEH-4619 (22/12, Sapir
 * picked the placement) the free-tools block at the top of /join/tools.
 */

export async function generateMetadata({ params }) {
  const { locale } = await params;
  // MEH-4619: indexed now that /join/tools links here (it was noindex while only
  // outreach reached it, MEH-4407); PublicPageReachabilityGuard holds the pair.
  return buildSeoPageMetadata(locale, { namespace: "seo.presence_check", path: "/join/check" });
}

export default async function PresenceCheckPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="min-h-svh bg-background text-text" data-testid="presence-check-page">
      <div className="mx-auto max-w-xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16">
        <PresenceCheck />
      </div>
    </div>
  );
}
