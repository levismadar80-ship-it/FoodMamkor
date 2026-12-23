// @ts-check
"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import Image from "next/image";
import { Leaf } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import FadeInSection from "@/components/FadeInSection";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";
import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";
import { producerPath } from "@/lib/producer-path";
import ExternalLink from "@/components/ui/ExternalLink";
import CardHeart from "@/components/CardHeart";
import { BusinessCardActionSurface, BusinessCardPhoto } from "@/components/ui/BusinessCardMedia";
import { buttonLook } from "@/components/ui/Button";
import HomeFeaturedProducts from "./HomeFeaturedProducts";
import { getRecentlyViewedIds, recentLayout, recentPrepaintScript, COMPACT_MAX, MAX_ENTRIES } from "@/lib/recently-viewed";
import { CARD_SURFACE } from "@/components/ui/cardSurface";
import { useCityLabel } from "@/lib/place-names-context";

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

export function HomeRecentlyViewed({ items, settled = true }) {
  const t = useTranslations();
  const [mounted, setMounted] = useState(false);
  const [expected, setExpected] = useState(/** @type {boolean | null} */ (null));
  useIsomorphicLayoutEffect(() => {
    // Once per mount: a Back must not make the shelf appear or vanish.
    setExpected((known) => known ?? recentLayout(getRecentlyViewedIds().length) === "shelf");
    setMounted(true);
  }, []);
  return (
    <HomeProducerStrip
      items={mounted && expected ? items : []}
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
    <HomeProducerStrip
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

// MEH-2743: the sizing classes the real card and the loading frame SHARE, so
// a card restyle cannot change one height without the other.
const STRIP_CARD = `shrink-0 w-[160px] ${CARD_SURFACE}`;
const STRIP_CARD_IMAGE = "w-full h-[100px] bg-green-50";
// Two lines like ProducerCard's name (line-clamp-2 + overflow-wrap:anywhere +
// dir="auto"), not one: a 160px card cut «בדיקת הזמנות AI 13/12» in the middle
// of the Latin run (15/12 review). min-h-10 = two text-sm lines, so every card
// in the strip keeps one height whether its name takes one line or two.
const STRIP_CARD_NAME = "font-headline-md font-bold text-sm leading-5 line-clamp-2 min-h-10 [overflow-wrap:anywhere]";
const STRIP_CARD_CITY = "text-xs truncate";

function HomeProducerStrip({
  items, heading, action = null, className, testIds, placeholderCount = 0, prepaintScript = null,
}) {
  const cityLabel = useCityLabel();
  // Hook must run unconditionally (rules of hooks) — before the empty-list return.
  const affordance = useScrollAffordance();
  const { scrollRef } = affordance;
  // MEH-1976: producer id → the image src that failed to load. Keyed rather
  // than a single boolean because these render inside a .map() — one shared
  // flag would blank every sibling when a single image 401s (MEH-1925).
  // Same rules-of-hooks constraint as `affordance` above: declared before the
  // early return, not after it.
  const [failedImgs, setFailedImgs] = useState({});
  if (!items.length && !placeholderCount) return null;
  // MEH-2743: still loading → the same section with empty card frames, so the
  // height matches the loaded strip (no jump when the real cards replace it).
  const placeholder = !items.length;
  // Pre-paint mode: hidden in the server HTML; the script after it may un-hide
  // it (suppressHydrationWarning covers that one attribute).
  const prepaint = placeholder && Boolean(prepaintScript);
  return (
    <>
      <section
        className={`max-w-7xl mx-auto px-4 ${className}`}
        data-testid={placeholder ? testIds.placeholder : testIds.section}
        aria-busy={placeholder || undefined}
        hidden={prepaint || undefined}
        suppressHydrationWarning={prepaint || undefined}
      >
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <SectionHeading>
            {heading}
          </SectionHeading>
          {action}
        </div>
        {/* MEH-1391: relative wrapper hosts the absolute arrow pair. */}
        <div className="relative">
          <ScrollArrows affordance={affordance} />
          <div
            ref={scrollRef}
            data-testid={testIds.rail}
            className="flex gap-4 overflow-x-auto pb-2 scrollbar-hide -mx-1 ps-1 after:content-[''] after:shrink-0 after:w-4"
          >
            {placeholder &&
              Array.from({ length: placeholderCount }, (_, i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className={STRIP_CARD}
                >
                  <SkeletonBlock as="div" tone="brand" className="w-full h-[100px]" />
                  <div className="p-2.5">
                    <p className={`${STRIP_CARD_NAME} invisible`}>&nbsp;</p>
                    <p className={`${STRIP_CARD_CITY} invisible`}>&nbsp;</p>
                  </div>
                </div>
              ))}
            {items.map((p) => {
            const href = producerPath(p);
            const imgSrc = optimizeCloudinary(p.images?.[0], { aspectRatio: IMAGE_RATIOS.strip, width: 320 });
            const onPhoto = Boolean(imgSrc && failedImgs[p.id] !== imgSrc);
            return (
              <BusinessCardActionSurface key={p.id} className={`relative ${STRIP_CARD}`} hasPhoto={onPhoto}>
                <Link
                  href={href}
                  data-testid={testIds.card}
                  className="block rounded-md transition group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                >
                  <BusinessCardPhoto className={`relative ${STRIP_CARD_IMAGE} overflow-hidden`} data-testid={testIds.image}>
                    {imgSrc && onPhoto ? (
                      <Image
                        src={imgSrc}
                        alt={p.name}
                        fill
                        sizes="160px"
                        className="object-cover group-hover:scale-105 transition duration-300"
                        onError={() => setFailedImgs((prev) => ({ ...prev, [p.id]: imgSrc }))}
                      />
                    ) : (
                      <div className="flex items-center justify-center h-full text-primary">
                        <Leaf size={32} aria-hidden="true" />
                      </div>
                    )}
                  </BusinessCardPhoto>
                  <div className="p-2.5">
                    <p className={`${STRIP_CARD_NAME} text-text`} dir="auto">{p.name}</p>
                    <p className={`${STRIP_CARD_CITY} text-fg-muted`}>{cityLabel(p.city)}</p>
                  </div>
                </Link>
                <CardHeart producer={p} />
              </BusinessCardActionSurface>
            );
            })}
          </div>
        </div>
      </section>
      {prepaint && <script dangerouslySetInnerHTML={{ __html: prepaintScript }} />}
    </>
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
    <p className="text-sm text-background/90" data-testid="home-featured-handover">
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
    <section className="bg-primary text-background" data-testid="home-featured">
      <div className="max-w-7xl mx-auto px-4 md:px-12 py-12 md:py-20">
        <div className="relative pt-4 mb-8">
          <span className="absolute top-0 start-0 w-10 h-[2px] bg-gold-on-dark" aria-hidden="true" />
          <h2 className="font-headline-lg text-2xl md:text-4xl font-bold text-background">{t("eyebrow")}</h2>
        </div>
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
              // for 13px text. The gold stays on the rule, quote border and link.
              <p className="text-sm font-semibold text-background/90" data-testid="home-featured-place">
                {place}
              </p>
            )}
            <FeaturedHandover handover={featured.handover} />
            {/* h3 under the "היכרות" h2, so heading navigation reaches the business. */}
            <h3 className="font-headline-lg font-bold text-4xl md:text-6xl leading-none text-background [word-break:keep-all] [overflow-wrap:anywhere]">
              {featured.name}
            </h3>
            <p data-testid="home-featured-quote" className="font-headline-md font-medium text-xl md:text-2xl leading-snug border-s-2 border-gold-on-dark ps-4">
              {featured.quote}
            </p>
            {featured.attribution && (
              <p className="text-sm text-background/90">{featured.attribution}</p>
            )}
            <HomeFeaturedProducts href={featured.href} products={featured.products} />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {featured.href && (
                // 22/12/2026: a filled pill, the band's one clear action (was a
                // gold-underlined text link); full width on a phone.
                <Link
                  href={featured.href}
                  className={`${buttonLook("onDark", "lg")} w-full md:w-auto font-semibold focus-visible:ring-2 focus-visible:ring-gold-on-dark`}
                  data-testid="home-featured-cta"
                >
                  {t("cta_meet", { name: featured.name })}
                </Link>
              )}
              {featured.writeHref && (
                <ExternalLink
                  href={featured.writeHref}
                  newTab
                  className="text-background/90 underline decoration-gold-on-dark underline-offset-4 hover:text-gold-on-dark transition rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark"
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
 * heading, now neutral plural, and the button, now «מצטרפים» like /join — one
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
