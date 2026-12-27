// @ts-check
/**
 * Module:   og/presence/[file]/route
 * Purpose:  GET /og/presence/<score>.png?l=<locale> — the link-preview image
 *           of a shared presence-check result (MEH-4407 v2): the score and
 *           one line about the free check. The share page
 *           (app/[locale]/join/check/s/[score]/page.js) points og:image here.
 * Touches:  nothing outside the server — no backend call, no stored answer.
 * Does NOT: lay out the card (lib/og-presence-card.js). Anything that is not
 *           a whole number 0–100, or a render failure, redirects to the site
 *           image: a broken preview is worse than a generic one.
 * Related:  lib/og-route.js (fonts, render, cache, fallback, shared with
 *           app/og/business/[file]/route.js).
 * History:  MEH-4407 v2 (creation).
 */
import * as Sentry from "@sentry/nextjs";
import { getTranslations } from "next-intl/server";
import { presenceCard } from "@/lib/og-presence-card";
import { ogFallback as fallback, ogPngResponse } from "@/lib/og-route";
import { parseShareScore, scoreBand } from "@/lib/presence-check";
import { knownLocale } from "@/i18n/languages";

/** @param {Request} request @param {{ params: Promise<{ file: string }> }} ctx */
export async function GET(request, ctx) {
  const { file } = await ctx.params;
  const score = parseShareScore(String(file || "").replace(/\.png$/i, ""));
  if (score === null) return fallback(request);
  const locale = knownLocale(new URL(request.url).searchParams.get("l"));
  try {
    const t = await getTranslations({ locale, namespace: "presence_check" });
    return await ogPngResponse((mark) =>
      presenceCard({
        score,
        band: scoreBand(score),
        outOf: t("result.out_of"),
        // The page's own heading and eyebrow, not a second copy of them.
        line: t("h1"),
        cta: t("eyebrow"),
        mark,
      }),
    );
  } catch (error) {
    Sentry.captureException(error, { extra: { route: "/og/presence/[file]", score } });
    return fallback(request);
  }
}
