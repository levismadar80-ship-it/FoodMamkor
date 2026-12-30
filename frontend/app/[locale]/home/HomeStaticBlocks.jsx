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
import ProducerStrip from "@/components/ProducerStrip";
import HomeFeaturedProducts from "./HomeFeaturedProducts";
import { getRecentlyViewedIds, recentLayout, recentPrepaintScript, COMPACT_MAX, MAX_ENTRIES } from "@/lib/recently-viewed";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";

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
  '(function(s){try{if(localStorage.getItem("token")&&localStorage.getItem("fav_strip_hint")==="1")s.hidden=false}catch(e){}})(document.currentScript.previousElementSibling)';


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
          className="shrink-0 whitespace-nowrap text-sm font-medium text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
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
 * The band's «how do I get it» line: delivery, pickup, both, or nothing when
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
    <p className="text-sm text-background" data-testid="home-featured-handover">
      {parts.join(" · ")}
    </p>
  );
}

/**
 * MEET A PRODUCER (P5 §10) — MEH-542, Direction A · split (design pass lock).
 * A magazine feature on ONE בית עסק — photo beside an editorial story, larger
 * and warmer than a ProducerCard (that stays the grid unit).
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
 *   logo?: string | null, // logo URL — the round badge over the photo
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
    ? optimizeCloudinary(featured.photo, { aspectRatio: IMAGE_RATIOS.featured, width: 900 })
    : null;
  // The tonal-plate branch below is described as "never a broken <img>", which
  // held only for a MISSING url. A url that 401s (MEH-1925) reached the <Image>
  // and rendered the broken glyph on the homepage. Now it falls through here.
  const photoFailed = failedSrc !== null && failedSrc === photo;
  // 22/12/2026 (Sapir's decision card): the business's logo, round, over the
  // photo's lower corner, the way Airbnb puts the host beside the listing.
  const logo = featured.logo
    ? optimizeCloudinary(featured.logo, { aspectRatio: IMAGE_RATIOS.square, width: 160 })
    : null;
  // MEH-2441 (Sapir 27/10, design-distinct): the feature sits on a full-bleed
  // brand-green band below the businesses grid, so the home page has one
  // strong colour moment instead of cream all the way down. The place leads
  // (cream /90 — gold-on-dark text is 4.04:1, under AA), then the name large,
  // then the business's own line as a quote.
  // The "מאחורי הקלעים" sub-heading and the long description were dropped —
  // the band carries one line of the business's voice, the producer page
  // carries the story.
  const categoryName = featured.category
    ? categoryLabel(tRoot, { name: featured.category, slug: featured.categorySlug })
    : null;
  const place = [cityLabel(featured.city), categoryName].filter(Boolean).join(" · ");
  return (
    // The space after the band is its own: the sections below only carry space
    // under them, so their heading sat 5px under the green (Sapir 27/12). Same
    // step as the mini-map leaves above the band (HomepageMiniMap.jsx).
    <section className="mb-12 md:mb-16 bg-primary text-background" data-testid="home-featured">
      <div className="max-w-7xl mx-auto px-4 md:px-12 py-12 md:py-20">
        {/* 27/12/2026 (Sapir): no short accent rule over the heading and no
            side bar on the quote. Both are stock decoration that reads as a
            generated page; the size of the type carries the order. */}
        <h2 className="mb-8 font-headline-lg text-2xl md:text-4xl font-bold text-background">{t("eyebrow")}</h2>
        {/* The column gap is in px on purpose: twelve columns carry eleven
            gaps, so a rem gap grows elevenfold with the reader's text size
            (150% text at 768px made the row 792px wide). 48px = gap-12 at the
            default size, so nothing moves there. */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-y-12 md:gap-x-[48px] items-end">
          <FadeInSection className="md:col-span-7 relative">
            {photo && !photoFailed ? (
              <Image
                src={photo}
                alt={featured.name}
                width={900}
                height={675}
                sizes="(max-width: 768px) 100vw, 58vw"
                // 22/12/2026: wide on a phone, so the name, the products and the
                // button share one screen with the photo; 4:3 from md as before.
                className="aspect-video md:aspect-[4/3] w-full object-cover"
                onError={() => setFailedSrc(photo)}
              />
            ) : (
              // tonal plate fallback — never a broken <img> (IMG-01 pattern)
              <div className="aspect-video md:aspect-[4/3] bg-primary-dark" aria-hidden="true" data-testid="home-featured-plate" />
            )}
            {logo && failedLogo !== logo && (
              <Image
                src={logo}
                alt=""
                width={64}
                height={64}
                className="absolute -bottom-8 start-4 w-16 h-16 rounded-full object-cover bg-background border-[3px] border-primary"
                data-testid="home-featured-logo"
                // A logo that fails to load leaves no broken glyph on the photo.
                onError={() => setFailedLogo(logo)}
              />
            )}
          </FadeInSection>
          {/* overflow-wrap is inherited by every line here: the business writes
              the text, and one long word («טבעוניים/צמחוניים») at 150% text was
              wider than the column and scrolled the whole page sideways. */}
          <FadeInSection
            className={`md:col-span-5 flex flex-col gap-4 [overflow-wrap:anywhere] ${logo ? "pt-6 md:pt-0" : ""}`}
            delay={0.1}
          >
            {place && (
              // Cream, not gold: gold-on-dark on bg-primary is 4.04:1, under AA
              // for 13px text. The gold stays on the link underline and focus ring.
              <p className="text-sm font-semibold text-background" data-testid="home-featured-place">
                {place}
              </p>
            )}
            <FeaturedHandover handover={featured.handover} />
            {/* h3 under the "היכרות" h2, so heading navigation reaches the business. */}
            <h3 className="font-headline-lg font-bold text-4xl md:text-6xl leading-none text-background [word-break:keep-all] [overflow-wrap:anywhere]" lang={hebrewLang(featured.name)}>
              {featured.name}
            </h3>
            <p data-testid="home-featured-quote" className="font-headline-md font-medium text-xl md:text-2xl leading-snug" lang={hebrewLang(featured.quote)}>
              {featured.quote}
            </p>
            {featured.attribution && (
              <p className="text-sm text-background">{featured.attribution}</p>
            )}
            <HomeFeaturedProducts href={featured.href} products={featured.products} />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {featured.href && (
                // 22/12/2026: a filled pill, the band's one clear action (was a
                // gold-underlined text link); full width on a phone.
                <BusinessLink
                  href={featured.href}
                  className={`${buttonLook("onDark", "lg")} w-full md:w-auto font-semibold focus-visible:ring-2 focus-visible:ring-gold-on-dark`}
                  data-testid="home-featured-cta"
                >
                  {t("cta_meet", { name: featured.name })}
                </BusinessLink>
              )}
              {featured.writeHref && (
                <ExternalLink
                  href={featured.writeHref}
                  newTab
                  className="text-background underline decoration-gold-on-dark underline-offset-4 hover:text-gold-on-dark transition rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark"
                >
                  {t("cta_write", { name: featured.name })}
                </ExternalLink>
              )}
            </div>
          </FadeInSection>
        </div>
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
