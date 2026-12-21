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
 * DO NOT link this page from the header or the footer. Entry points for now:
 * outreach messages and posts. An entry on /join waits for a placement study
 * (workflow rule 37).
 */

export async function generateMetadata({ params }) {
  const { locale } = await params;
  // MEH-4407: noindex while the page is reached from outreach only (no link on
  // the site yet); PublicPageReachabilityGuard holds the pair.
  const meta = await buildSeoPageMetadata(locale, { namespace: "seo.presence_check", path: "/join/check" });
  return { ...meta, robots: { index: false, follow: true } };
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
