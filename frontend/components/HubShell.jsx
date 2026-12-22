// @ts-check
"use client";

/**
 * Module:   HubShell
 * Purpose:  MEH-3013 — the ONE head every «מה קורה» tab renders: the photo
 *           hero (eyebrow · H1 · subtitle) and, directly under it, the shared
 *           tab row. Four routes are four tabs of one hub, so switching tabs
 *           must change the words and the list, never the frame: same hero
 *           height, same type, same tab-row position, same content width.
 * Does NOT: render anything below the tab row. Each tab keeps its own
 *           filters and list; `HUB_CONTENT_CLASS` (lib/hub-layout.js) is the width they share.
 *           The tab row itself (gates, keyboard, in-place switch) is still
 *           owned by ListingHubTabs — this only fixes WHERE it sits.
 * Related:  components/ListingHubTabs.jsx (the row; HUB_TABS lists the four
 *           routes), __tests__/HubShellGuard.test.js (fails when a hub route
 *           builds its own head, or the row is mounted outside this shell).
 * History:  MEH-3013 (creation — /rescue had no hero and its own H1 above the
 *           tabs, /group-buys a short centred hero; both read as another site
 *           next to /events). Hero lifted from EventsClient (MEH-788).
 *           MEH-3113 (low band 150/200px min-height, smaller type: first
 *           event 662→536px at 375, 703→543px at 1440, measured; scrim
 *           kept ≥ 0.6 alpha to the top edge).
 */

import ListingHubTabs from "@/components/ListingHubTabs";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { cssUrl } from "@/lib/css-url";
import PageTitle from "@/components/ui/PageTitle";

// MEH-788: a photo smart-cropped (g_auto) to a wide 16:9 band.
// 22/12 (Sapir, MEH-1130): a listed business's own photo instead of stock —
// Meshek 24's olive grove, uploaded by the business's own account (Terms 7.4),
// kept as a site-owned COPY under site/ (the business's upload is destroyed
// when the owner replaces it, MEH-375). Source 1200x900, narrower than
// `wide: true` assumes: the w_1920 band upscales it under the scrim, and the
// R2 copy stays 1200px (the mirror only downsizes).
// REUSES: app/[locale]/events/EventsClient.jsx (MEH-788 hero, moved here)
const HERO_MAX_WIDTH = 1920;
const HUB_HERO_SRC =
  "https://res.cloudinary.com/dfzpscjks/image/upload/v1797960818/site/business-meshek-24-grove.jpg";
const HUB_HERO_IMAGE = optimizeCloudinary(HUB_HERO_SRC, { aspectRatio: "16:9", width: HERO_MAX_WIDTH, wide: true });
// MEH-4190 follow-up (Cloudinary bandwidth, 03/12): below md the band is
// ~390×150 CSS px under a ≥0.6 scrim, and cover scales the 16:9 photo by
// width (the band is wider than 16:9), so the phone needs the band's width
// × DPR plus the 5% Ken Burns inset, not 1920px. w_900 fits a 2x phone up
// to ~390px; a 3x phone or a 640–767px tablet gets a slightly upscaled photo
// under the ≥0.6 scrim. Measured 03/12 on a 390px phone: w_1920 292KB → w_900
// 105KB, and only the w_900 file was requested.
const HERO_PHONE_WIDTH = 900;
const HUB_HERO_IMAGE_PHONE = optimizeCloudinary(HUB_HERO_SRC, { aspectRatio: "16:9", width: HERO_PHONE_WIDTH });

// MEH-788: green-900 scrim, bottom-anchored, so white H1 + subtitle hold
// ≥ 4.5:1 over ANY crop.
// MEH-3113: the band is now low and its text fills most of it (and at 200%
// text the band grows with the text), so the scrim no longer fades to 0 at
// the top. Worst case is the eyebrow at 200% text, ~92% up: alpha ≈ 0.68,
// white over a pure-white crop ≈ 4.9:1. Min alpha 0.6 at the very top edge.
const HERO_SCRIM =
  "linear-gradient(to top," +
  "rgb(20 50 40 / 0.92) 0%," +
  "rgb(20 50 40 / 0.88) 50%," +
  "rgb(20 50 40 / 0.76) 85%," +
  "rgb(20 50 40 / 0.6) 100%)";

/**
 * @param {object} props
 * @param {string} props.active        HUB_TABS[].value of the tab showing
 * @param {string} props.eyebrow
 * @param {string} props.title         the page's only H1
 * @param {string} props.subtitle
 * @param {React.ReactNode} [props.subtitleAction] optional inline action at the end of the subtitle
 * @param {string} [props.image]       optimized hero URL for every width; default = the market photo, phone-sized below md
 * @param {function} [props.onSelect]  passed through to ListingHubTabs
 * @param {React.ReactNode} [props.toolbar] Events discovery controls for the responsive tab row
 * @param {React.ReactNode} [props.action] passed through to ListingHubTabs
 * @param {{ groupBuys?: number | null, rescue?: number | null }} [props.serverSupply] passed through to ListingHubTabs (MEH-3076)
 */
export default function HubShell({ active, eyebrow, title, subtitle, subtitleAction = null, image, onSelect = null, action = null, toolbar = null, serverSupply = null }) {
  const phoneImage = image || HUB_HERO_IMAGE_PHONE;
  const wideImage = image || HUB_HERO_IMAGE;
  return (
    <>
      {/* Full-bleed Ken Burns hero; honours prefers-reduced-motion through the
          global off-switch (globals.css). */}
      <section
        data-testid="hub-hero"
        className="relative isolate w-full overflow-hidden flex flex-col justify-end min-h-[150px] md:min-h-[200px]"
      >
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <div
            className="kenburns-right absolute bg-[image:var(--hub-hero-phone)] md:bg-[image:var(--hub-hero-wide)]"
            // A CSS variable per width, so the phone never downloads the wide
            // file: only the background-image that applies is fetched.
            // REUSES: app/[locale]/home/HomeHero.jsx:217 (MEH-2850 pattern).
            // CSS custom properties are not in React's CSSProperties type.
            style={/** @type {import("react").CSSProperties} */ ({
              inset: "-5%",
              "--hub-hero-phone": cssUrl(phoneImage),
              "--hub-hero-wide": cssUrl(wideImage),
              backgroundSize: "cover",
              backgroundPosition: "center",
              backgroundRepeat: "no-repeat",
            })}
          />
        </div>
        <div className="absolute inset-0" aria-hidden="true" style={{ backgroundImage: HERO_SCRIM }} />
        {/* MEH-3113: a low band (big-sites review, wave 1) so the list starts in the
            first screen. min-h, not h, and the text in normal flow: at 200% text
            the band grows instead of clipping the title. */}
        <div className="relative px-4 pt-8 pb-3.5 md:px-14 md:pt-10 md:pb-6 text-background">
          <div className="max-w-5xl mx-auto">
            <p className="text-xs font-semibold text-green-100">{eyebrow}</p>
            <PageTitle kind="page" tone="onDark" className="mt-1 md:mt-2">
              {title}
            </PageTitle>
            {subtitleAction ? (
              <div className="mt-1 text-sm leading-snug text-background/85 md:mt-1.5 md:text-lg">
                <span data-testid="hub-hero-subtitle">{subtitle}</span>{" "}{subtitleAction}
              </div>
            ) : (
              <p className="mt-1 text-sm leading-snug text-background/85 md:mt-1.5 md:text-lg">{subtitle}</p>
            )}
          </div>
        </div>
      </section>

      <ListingHubTabs active={active} onSelect={onSelect} action={action} toolbar={toolbar} serverSupply={serverSupply} />
    </>
  );
}
