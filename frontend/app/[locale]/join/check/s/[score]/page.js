// @ts-check
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import PresenceCheck from "@/components/join/PresenceCheck";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";
import { parseShareScore } from "@/lib/presence-check";
import { buildEntityTitle, urlForLocalePath } from "@/lib/i18n-seo";

/**
 * Module:   join/check/s/[score]/page
 * Purpose:  The link an owner shares after the presence check (MEH-4407 v2,
 *           Sapir 13/12): the same check, so whoever opens it can take it
 *           too, and a preview image that shows the sharer's score
 *           (/og/presence/<score>.png). Only the number is in the link —
 *           no answers, no name.
 * Does NOT: show the sharer's result: the page is the quiz from its first
 *           question, like /join/check.
 * Related:  app/[locale]/join/check/page.js · components/join/PresenceActions.jsx.
 */

const SCORES = Array.from({ length: 101 }, (_, i) => String(i));

export function generateStaticParams() {
  return SCORES.map((score) => ({ score }));
}

export async function generateMetadata({ params }) {
  const { locale, score: raw } = await params;
  const score = parseShareScore(raw);
  if (score === null) return {};
  const meta = await buildSeoPageMetadata(locale, { namespace: "seo.presence_check", path: "/join/check" });
  const t = await getTranslations({ locale, namespace: "presence_check.result" });
  const title = buildEntityTitle(t("og.title", { score }), locale);
  return {
    ...meta,
    // A shared result is not a page of its own for search: noindex, and the
    // canonical stays /join/check (from buildSeoPageMetadata).
    robots: { index: false, follow: true },
    // Its own address, not the quiz's: Facebook shows the card of og:url, so the
    // quiz's address would swap the sharer's score for the general picture.
    openGraph: { ...meta.openGraph, url: urlForLocalePath(`/join/check/s/${score}`, locale), title, images: [`/og/presence/${score}.png?l=${locale}`] },
    twitter: { card: "summary_large_image", title, images: [`/og/presence/${score}.png?l=${locale}`] },
  };
}

export default async function PresenceSharePage({ params }) {
  const { locale, score } = await params;
  if (parseShareScore(score) === null) notFound();
  setRequestLocale(locale);
  return (
    <div className="min-h-svh bg-background text-text" data-testid="presence-check-page">
      <div className="mx-auto max-w-xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16">
        <PresenceCheck />
      </div>
    </div>
  );
}
