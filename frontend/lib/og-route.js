// @ts-check
/**
 * Module:   og-route
 * Purpose:  The shared half of our link-preview image routes: the two fonts
 *           and the logo mark, read once per server instance; the PNG render;
 *           the cache header; and the 302 to the site image when anything
 *           fails.
 * Touches:  reads app/og/business/[file]/fonts/* and public/favicon.svg.
 * Does NOT: lay out a card (lib/og-producer-card.js, lib/og-presence-card.js)
 *           or decide what a route shows: each route builds its own element.
 * Related:  app/og/business/[file]/route.js, app/og/presence/[file]/route.js.
 * History:  MEH-3329 (business route, where this lived); MEH-4407 v2 (moved
 *           here when the presence route needed the same, clone-ratchet).
 */
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { OG_SIZE, markSrc } from "@/lib/og-producer-card";

// MEH-3590: the JPEG — the 1.26 MB PNG is too heavy for WhatsApp (MEH-2827).
const FALLBACK = "/og-image.jpg";
const FALLBACK_CACHE = "public, max-age=300, s-maxage=300";
const CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

const FONT_DIR = join(process.cwd(), "app", "og", "business", "[file]", "fonts");

/** 302 to the site image, briefly cached so a crawler retry does not hammer the backend. @param {Request} request */
export function ogFallback(request) {
  const location = new URL(FALLBACK, request.url).toString();
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": FALLBACK_CACHE } });
}

// Static assets, read once per server instance, lazily — a failed read lands
// in the request's catch (→ site image), never as an unhandled rejection.
// Paths built from process.cwd(), as in the Next opengraph-image guide, so
// output tracing ships the files with the route.
/** @type {Promise<[Buffer, Buffer, string]> | null} */
let assets = null;
function loadOgAssets() {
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

/**
 * Render a card to a cached PNG response. Throws on a missing font or a
 * render failure, so the route's catch can report it and fall back.
 * @param {(mark: string) => unknown} build gets the logo mark's src, returns the card element
 */
export async function ogPngResponse(build) {
  const [frank, heebo, mark] = await loadOgAssets();
  const png = Buffer.from(
    await new ImageResponse(/** @type {any} */ (build(markSrc(mark))), {
      ...OG_SIZE,
      fonts: [
        { name: "Frank", data: frank, weight: 700, style: "normal" },
        { name: "Heebo", data: heebo, weight: 400, style: "normal" },
      ],
    }).arrayBuffer(),
  );
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": CACHE } });
}
