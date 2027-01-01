// @ts-check
"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import Image from "next/image";
import { useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import FadeInSection from "@/components/FadeInSection";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import BusinessLink from "@/components/BusinessLink";
import ExternalLink from "@/components/ui/ExternalLink";
import { buttonLook } from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import ProducerStrip from "@/components/ProducerStrip";
import HomeFeaturedProducts from "./HomeFeaturedProducts";
import { getRecentlyViewedIds, recentLayout, recentPrepaintScript, COMPACT_MAX, MAX_ENTRIES } from "@/lib/recently-viewed";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";
import { hyphenBeforeLatin } from "@/lib/latin-prefix";
import DotFacts from "@/components/ui/DotFacts";

/**
 * RECENTLY VIEWED (task 13) — horizontal scroll strip of producers
 * the user opened recently (7-day TTL applied by the hook). Hidden
 * when the list is empty. MEH-1391: desktop scroll arrows via the
 * shared useScrollAffordance hook.
 *
 * ADR-046: after discovery, so even a previously visited test or pending
 * placeholder cannot push the business list down. The strip still reserves
 * its own height for an expected result to avoid moving content after it.
 */
// Server render has no layout effects; this only flips `mounted` on the client.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const RECENT_PLACEHOLDER_CARDS = 3;
// Reads the same key and the same TTL as lib/recently-viewed.js (tested).
// MEH-3080 (22/12): only for three or more; one or two show nothing.
export const RECENT_PREPAINT_SCRIPT = recentPrepaintScript(COMPACT_MAX + 1, MAX_ENTRIES);

/**
 * @param {{ items: any[], settled?: boolean, elsewhere?: Array<string | number> }} props
 *   `elsewhere`: the favorites, newest first. The ones «המועדפים שלך» right
 *   above shows are left out here, and fewer than three left is no row (Sapir
 *   29/12/2026).
 */
export function HomeRecentlyViewed({ items, settled = true, elsewhere = [] }) {
  const t = useTranslations();
  const taken = new Set(elsewhere.slice(0, FAVORITES_STRIP_MAX).map(String));
  const left = items.filter((p) => !taken.has(String(p.id)));
  const enough = left.length === items.length || recentLayout(left.length) === "shelf";
  const [mounted, setMounted] = useState(false);
  const [expected, setExpected] = useState(/** @type {boolean | null} */ (null));
  useIsomorphicLayoutEffect(() => {
    // Once per mount: a Back must not make the shelf appear or vanish.
    setExpected((known) => known ?? recentLayout(getRecentlyViewedIds().length) === "shelf");
    setMounted(true);
  }, []);
  return (
    <ProducerStrip
      items={mounted && expected && enough ? left : []}
      heading={t("home.recent.heading")}
      className="pt-6 pb-2"
      placeholderCount={!mounted || (expected && !settled) ? RECENT_PLACEHOLDER_CARDS : 0}
      prepaintScript={mounted ? null : RECENT_PREPAINT_SCRIPT}
      testIds={{
        section: "home-recently-viewed",
        placeholder: "home-recent-placeholder",
        rail: "home-recent-rail",
        card: "home-recent-card",
        image: "home-recent-card-image",
      }}
    />
  );
}

/**
 * MEH-2724 — «המועדפים שלך»: the signed-in user's saved businesses.
 * Same card as «צפית לאחרונה». A separate row only — the main
 * grid keeps one order for everyone (LOCK: nothing personal touches ranking).
 * Hidden when signed out / 0 favorites. While loading it is hidden too,
 * except when `reserve` (MEH-2743: this browser's user had favorites last
 * visit) — then a same-height placeholder holds the space so the page below
 * does not jump when the cards arrive. The server cannot see localStorage, so
 * the placeholder is in the server HTML `hidden`, and an inline script right
 * after it un-hides it before the first paint when the hint (and a session
 * token) are there — measured: un-hiding it only at hydration moved the jump
 * from ~5 s to ~0.7 s instead of removing it.
 * Capped at FAVORITES_STRIP_MAX, then «לכל המועדפים» → /favorites.
 */
export const FAVORITES_STRIP_MAX = 10;
const FAVORITES_PLACEHOLDER_CARDS = 3;
// Key + value must match STRIP_HINT_KEY in lib/favorites-cache.js (tested).
const FAVORITES_PREPAINT_SCRIPT =
  '(function(s){try{if(localStorage.getItem("token")&&localStorage.getItem("fav_strip_hint")==="1")s.hidden=false}catch(e){/*storage refused: the strip shows after load*/}})(document.currentScript.previousElementSibling)';


export function HomeFavoritesStrip({ items, reserve = false }) {
  const t = useTranslations();
  // Before mount (server HTML + hydration) the hidden pre-paint placeholder is
  // rendered; right after mount (same frame) `reserve` decides.
  const [mounted, setMounted] = useState(false);
  useIsomorphicLayoutEffect(() => setMounted(true), []);
  return (
    <ProducerStrip
      items={items.slice(0, FAVORITES_STRIP_MAX)}
      heading={t("home.favorites_strip.heading")}
      action={
        <Link
          href="/favorites"
          data-testid="home-favorites-all"
          className="tap-area shrink-0 whitespace-nowrap text-sm font-medium text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          {t("home.favorites_strip.all")}
        </Link>
      }
      className="pt-6 pb-2"
      placeholderCount={reserve || !mounted ? FAVORITES_PLACEHOLDER_CARDS : 0}
      prepaintScript={mounted ? null : FAVORITES_PREPAINT_SCRIPT}
      testIds={{
        section: "home-favorites-strip",
        placeholder: "home-favorites-placeholder",
        rail: "home-favorites-rail",
        card: "home-favorites-card",
        image: "home-favorites-card-image",
      }}
    />
  );
}

/**
 * The panel's «how do I get it» line: delivery, pickup, both, or nothing when
 * the business set neither (22/12/2026, Sapir's decision card).
 * @param {{ handover?: { delivery: "nationwide"|"some"|null, pickupCity: string|null, morePickup: boolean } }} props
 */
function FeaturedHandover({ handover }) {
  const t = useTranslations("home.featured");
  const tDelivery = useTranslations("group_buys.delivery");
  const cityLabel = useCityLabel();
  if (!handover) return null;
  const { delivery, pickupCity, morePickup } = handover;
  const parts = [
    delivery && (delivery === "nationwide" ? tDelivery("nationwide") : t("delivery_some")),
    pickupCity && t(morePickup ? "pickup_city_more" : "pickup_city", { city: cityLabel(pickupCity) }),
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <DotFacts className="text-sm" data-testid="home-featured-handover" facts={parts} />
  );
}

/**
 * MEET A PRODUCER (P5 §10) — MEH-542, Direction A · split (design pass lock).
 * ONE בית עסק, larger than a ProducerCard (that stays the grid unit): its
 * photo with a sand panel joined to it (Sapir 30/12/2026).
 *
 * Data-driven by design: `featured` is an editorial object authored per
 * feature — null/missing ⇒ the section renders NOTHING (the prod state until
 * a real business is featured). No fictional placeholder content ships; the
 * design's persona example copy stays in the freeze file only. Frame copy
 * (eyebrow / CTA patterns) is locked from the freeze via home.featured.*.
 *
 * @param {object} props
 * @param {?{
 *   quote: string,        // feature headline — display line, no terminal period
 *   name: string,         // first name — interpolated into both CTAs
 *   attribution: string,  // "שם מלא · עסק, עיר" meta line (middle-dot rhythm)
 *   category?: string,
 *   categorySlug?: string,
 *   city?: string,
 *   photo?: string,       // Cloudinary URL — helper applies f_auto,q_auto
 *   href?: string,        // producer-page target; meet-CTA hidden without it
 *   writeHref?: string,   // WhatsApp target; write-CTA hidden without it
 *   products?: any[],     // up to three with a photo, read with the business; none = no row
 *   logo?: string | null, // logo URL — round, beside the name
 *   handover?: { delivery: "nationwide"|"some"|null, pickupCity: string|null, morePickup: boolean },
 * }} props.featured
 */
export function HomeFeaturedProducer({ featured }) {
  const t = useTranslations("home.featured");
  const tRoot = useTranslations();
  const cityLabel = useCityLabel();
  // MEH-1976: above the `if (!featured)` early return — hooks cannot be
  // conditional. Holds the src that failed so a new photo clears it on render.
  const [failedSrc, setFailedSrc] = useState(null);
  const [failedLogo, setFailedLogo] = useState(null);
  if (!featured) return null;
  const photo = featured.photo
    ? optimizeCloudinary(featured.photo, { aspectRatio: IMAGE_RATIOS.featured, width: 1200 })
    : null;
  // The tonal-plate branch below is described as "never a broken <img>", which
  // held only for a MISSING url. A url that 401s (MEH-1925) reached the <Image>
  // and rendered the broken glyph on the homepage. Now it falls through here.
  const photoFailed = failedSrc !== null && failedSrc === photo;
  const logo = featured.logo
    ? optimizeCloudinary(featured.logo, { aspectRatio: IMAGE_RATIOS.square, width: 160 })
    : null;
  const showLogo = logo && failedLogo !== logo;
  const categoryName = featured.category
    ? categoryLabel(tRoot, { name: featured.category, slug: featured.categorySlug })
    : null;
  const place = [cityLabel(featured.city), categoryName].filter(Boolean).join(" · ");
  return (
    // 30/12/2026 (Sapir's decision cards): the photo with a sand panel joined
    // to it, one block on the page's cream. It was a full-bleed green band
    // whose photo and text stood apart, with an empty green row beside the logo.
    // Its own space on both sides: the shelves above carry almost none
    // (Sapir 27/12). Same step as the mini-map (HomepageMiniMap.jsx). Right
    // after «מה קורה» or the rescue bags, which end with a full step of their
    // own, it adds none above: the two together left a hole of 144px.
    <section
      className="my-12 md:my-16 [[data-testid=home-whats-on]+&]:mt-0 [[data-testid=rescue-home-module]+&]:mt-0"
      data-testid="home-featured"
    >
      {/* The same edges as the grid above and the map below. */}
      <div className="max-w-7xl mx-auto md:px-4">
        <SectionHeading className="mb-4 md:mb-7 px-4 md:px-0">{t("eyebrow")}</SectionHeading>
        <FadeInSection data-testid="home-featured-block" className="grid grid-cols-1 md:grid-cols-12 overflow-hidden bg-background-alt text-text md:min-h-[520px] md:rounded-xl">
          {/* From md the photo fills the panel's height, however long the text. */}
          <div className="relative aspect-[4/3] md:aspect-auto md:col-span-6 lg:col-span-7">
            {photo && !photoFailed ? (
              <Image
                src={photo}
                alt={featured.name}
                fill
                sizes="(max-width: 768px) 100vw, 58vw"
                className="object-cover"
                onError={() => setFailedSrc(photo)}
              />
            ) : (
              // tonal plate fallback — never a broken <img> (IMG-01 pattern)
              <div className="absolute inset-0 bg-primary-dark" aria-hidden="true" data-testid="home-featured-plate" />
            )}
          </div>
          {/* overflow-wrap is inherited by every line here: the business writes
              the text, and one long word («טבעוניים/צמחוניים») at 150% text was
              wider than the column and scrolled the whole page sideways. */}
          <div className="min-w-0 md:col-span-6 lg:col-span-5 flex flex-col justify-center gap-5 px-4 pt-6 pb-7 md:p-8 lg:p-12 [overflow-wrap:anywhere]">
            {/* The rem basis sends the name under the logo at large text, where
                the space beside it would split words. */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              {showLogo && (
                <Image
                  src={logo}
                  alt=""
                  width={72}
                  height={72}
                  className="shrink-0 w-[60px] h-[60px] lg:w-[72px] lg:h-[72px] rounded-full object-cover bg-background border border-border"
                  data-testid="home-featured-logo"
                  // A logo that fails to load leaves no broken glyph in the panel.
                  onError={() => setFailedLogo(logo)}
                />
              )}
              <div className="min-w-0 flex-1 basis-36">
                {/* h3 under the "היכרות" h2, so heading navigation reaches the business. */}
                <h3 className="font-headline-lg font-bold text-3xl lg:text-4xl leading-tight text-text [word-break:keep-all] [overflow-wrap:anywhere]" lang={hebrewLang(featured.name)}>
                  {featured.name}
                </h3>
                {place && (
                  <p className="mt-1 text-sm font-medium text-text" data-testid="home-featured-place">
                    {place}
                  </p>
                )}
              </div>
            </div>
            <p data-testid="home-featured-quote" className="font-medium text-lg lg:text-xl leading-relaxed" lang={hebrewLang(featured.quote)}>
              {featured.quote}
            </p>
            {featured.attribution && <p className="text-sm">{featured.attribution}</p>}
            <HomeFeaturedProducts href={featured.href} products={featured.products} />
            <FeaturedHandover handover={featured.handover} />
            {(featured.href || featured.writeHref) && (
              // In the middle of the panel at every width (Sapir 30/12/2026).
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
                {featured.href && (
                  // The panel's one clear action; full width on a phone.
                  <BusinessLink
                    href={featured.href}
                    className={`${buttonLook("primary", "lg")} w-full md:w-auto py-2 text-center font-semibold`}
                    data-testid="home-featured-cta"
                  >
                    {t("cta_meet", { name: featured.name })}
                  </BusinessLink>
                )}
                {featured.writeHref && (
                  <ExternalLink
                    href={featured.writeHref}
                    newTab
                    className="inline-flex items-center min-h-touch text-primary underline underline-offset-4 hover:text-primary-dark transition rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {hyphenBeforeLatin(t("cta_write", { name: featured.name }))}
                  </ExternalLink>
                )}
              </div>
            )}
          </div>
        </FadeInSection>
      </div>
    </section>
  );
}

/**
 * CTA — the closing business band.
 * MEH-2824: the shared full-green ClosingCtaBand (was MEH-1041's cream surface
 * + green pill). It is the last section before the footer (HomeClient.jsx), so
 * it ends the page on the brand green like /join. Copy unchanged except the
 * heading, now neutral plural, and the button, now «פותחים חנות» like /join — one
 * band, one button site-wide (Sapir 08/11; home.cta.button retired).
 */
/** @param {{ communityProducersCount?: number | null }} props */
export function HomeCTA({ communityProducersCount = null }) {
  const t = useTranslations();
  return (
    <ClosingCtaBand
      data-testid="home-cta"
      title={t("nav.business_question")}
      body={[
        communityProducersCount != null && communityProducersCount > 0
          ? t("home.cta.body_with_count", { count: communityProducersCount })
          : t("home.cta.body_l1"),
        t("home.cta.body_l2"),
        t("home.cta.body_l3"),
      ]}
      ctaHref="/join"
      ctaLabel={t("join.cta")}
    />
  );
}
