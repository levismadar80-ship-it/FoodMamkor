// @ts-check
/**
 * Module:   og/business/[file]/route
 * Purpose:  GET /og/business/<slug>.png — the branded link-preview image of a
 *           business page with no photo (MEH-3329): a typographic card, ~50KB
 *           PNG, under WhatsApp's 300KB. lib/seo.js points og:image here
 *           with `?v=<updated_at>`, so an edited page gets a new URL and
 *           Facebook's cache cannot serve the old card.
 * Touches:  GET /producers/by-slug/{slug} (backend).
 * Does NOT: decide which URL the page advertises (lib/seo.js), or lay out the
 *           card (lib/og-producer-card.js). Any failure — unknown slug, gone
 *           business, backend down — redirects to the site image rather than
 *           erroring: a broken preview is worse than a generic one.
 * Related:  app/[locale]/[slug]/page.js getProducerBySlug (same endpoint);
 *           lib/og-route.js (fonts, render, cache, fallback).
 * History:  MEH-3329 (creation); MEH-4407 v2 (shared half moved to lib/og-route.js).
 */
import * as Sentry from "@sentry/nextjs";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { isSlugShaped, decodeSlugParam } from "@/lib/slug";
import { producerCard } from "@/lib/og-producer-card";
import { ogFallback as fallback, ogPngResponse } from "@/lib/og-route";

async function getProducer(slug) {
  if (!isSlugShaped(slug)) return null;
  const res = await serverFetch(`${API_URL}/producers/by-slug/${encodeURIComponent(slug)}`, {
    next: { revalidate: 3600 },
  });
  return res.ok ? res.json() : null;
}

/** @param {Request} request @param {{ params: Promise<{ file: string }> }} ctx */
export async function GET(request, ctx) {
  const { file } = await ctx.params;
  const slug = decodeSlugParam(String(file || "").replace(/\.png$/i, ""));
  try {
    const producer = await getProducer(slug);
    // MEH-2952 chunk 3: a test business (noindex) gets no named card.
    if (!producer?.name || producer.noindex) return fallback(request);
    return await ogPngResponse((mark) =>
      producerCard({
        name: producer.name,
        type: producer.categories?.[0]?.name || "",
        city: producer.city || "",
        // Photo template parked: a photo card is ~690KB as PNG, over WhatsApp's
        // 300KB, and needs a JPEG encoder (see MEH-3329 PR). Only the
        // typographic card ships; a business with a photo keeps its photo.
        photo: null,
        mark,
      }),
    );
  } catch (error) {
    // A missing font or a render failure would otherwise turn every card into
    // the generic image with no trace (review on the MEH-3329 PR).
    Sentry.captureException(error, { extra: { route: "/og/business/[file]", slug } });
    return fallback(request);
  }
}
