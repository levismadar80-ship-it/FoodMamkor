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
 * Related:  app/og/business/[file]/route.js (same fonts, fallback and cache).
 * History:  MEH-4407 v2 (creation).
 */
import { ImageResponse } from "next/og";
import * as Sentry from "@sentry/nextjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getTranslations } from "next-intl/server";
import { OG_SIZE, markSrc } from "@/lib/og-producer-card";
import { presenceCard } from "@/lib/og-presence-card";
import { parseShareScore, scoreBand } from "@/lib/presence-check";

const FALLBACK = "/og-image.jpg";
// The image for a score never changes until the copy does: cache like the business card.
const CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";
const FALLBACK_CACHE = "public, max-age=300, s-maxage=300";
// REUSES: app/og/business/[file]/route.js — the same two fonts, not a second copy.
const FONT_DIR = join(process.cwd(), "app", "og", "business", "[file]", "fonts");

function fallback(request) {
  const location = new URL(FALLBACK, request.url).toString();
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": FALLBACK_CACHE } });
}

let assets = null;
function loadAssets() {
  assets ??= Promise.all([
    readFile(join(FONT_DIR, "FrankRuhlLibre-Bold.ttf")),
    readFile(join(FONT_DIR, "Heebo-Regular.ttf")),
    readFile(join(process.cwd(), "public", "favicon.svg"), "utf8"),
  ]).catch((err) => {
    assets = null;
    throw err;
  });
  return assets;
}

/** @param {Request} request @param {{ params: Promise<{ file: string }> }} ctx */
export async function GET(request, ctx) {
  const { file } = await ctx.params;
  const score = parseShareScore(String(file || "").replace(/\.png$/i, ""));
  if (score === null) return fallback(request);
  const locale = new URL(request.url).searchParams.get("l") === "en" ? "en" : "he";
  try {
    const t = await getTranslations({ locale, namespace: "presence_check" });
    const [frank, heebo, mark] = await loadAssets();
    const element = presenceCard({
      score,
      band: scoreBand(score),
      outOf: t("result.out_of"),
      // The page's own heading and eyebrow, not a second copy of them.
      line: t("h1"),
      cta: t("eyebrow"),
      mark: markSrc(mark),
    });
    const png = Buffer.from(
      await new ImageResponse(/** @type {any} */ (element), {
        ...OG_SIZE,
        fonts: [
          { name: "Frank", data: frank, weight: 700, style: "normal" },
          { name: "Heebo", data: heebo, weight: 400, style: "normal" },
        ],
      }).arrayBuffer(),
    );
    return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": CACHE } });
  } catch (error) {
    Sentry.captureException(error, { extra: { route: "/og/presence/[file]", score } });
    return fallback(request);
  }
}
