// @ts-check
import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { ArrowRight } from "@phosphor-icons/react/ssr";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import { BusinessStrip } from "@/components/join/RecentBusinesses";
import JoinTypeLinks from "@/components/join/JoinTypeLinks";
import Heading from "@/components/ui/Heading";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { producerPath } from "@/lib/producer-path";
import { landingMetadata } from "@/lib/landing-listing";
import { isJoinTypeIndexable, typeBusinessesOrNull, typeShowcase } from "@/lib/join-type-listing";
import { JOIN_TYPE_FAQ, JOIN_TYPE_POINTS, JOIN_TYPES, joinTypeBySlug, joinTypePath } from "@/lib/join-types";
import { JOIN_CTA } from "@/components/join/join-cta";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Module:   join/for/[type]/page
 * Purpose:  One /join page per food type (cakes, bakery, farm, dairy and
 *           eggs, pantry, cooked to order), for owners who search «אתר
 *           הזמנות לעוגות» and never heard of Mehamakor (Sapir 21/12/2026).
 *           Title beside the photos of three real businesses of this type →
 *           three things the page gives, beside a real screen → two type
 *           questions → the other types → closing band.
 * Touches:  GET /categories and GET /producers?category=… (public, cached an
 *           hour); the photos and the logo row fail soft and hide under 3 businesses.
 * Does NOT: claim a tool the site lacks (every point maps to an entry in
 *           lib/business-features.js), say whether a licence is required
 *           (open question to Sapir), or repeat the full /join (it links back).
 * Related:  lib/join-types.js · components/join/RecentBusinesses.jsx
 *           (BusinessStrip) · app/[locale]/join/page.js (links here).
 * History:  MEH-4619 (creation, 21/12/2026); MEH-4467 (photos and a screen instead
 *           of three boxes, 24/12/2026).
 */

export function generateStaticParams() {
  return JOIN_TYPES.map((t) => ({ type: t.slug }));
}

export async function generateMetadata({ params }) {
  const { locale, type } = await params;
  const entry = joinTypeBySlug(type);
  if (!entry) return {};
  const t = await getTranslations({ locale, namespace: `seo.join_types.${entry.key}` });
  const meta = landingMetadata({ title: t("title"), description: t("description"), path: joinTypePath(entry.slug), locale });
  // The same rule decides the sitemap (lib/join-type-listing.js).
  return (await isJoinTypeIndexable(entry)) ? meta : { ...meta, robots: { index: false, follow: true } };
}

/** The type's listed businesses for the logo row; [] when anything fails. */
async function typeBusinesses(entry) {
  return (await typeBusinessesOrNull(entry)) ?? [];
}

const LINK_CLASS = "inline-flex min-h-touch items-center gap-1 font-semibold text-primary underline underline-offset-4 focus-ring rounded-md";
const WRAP = "mx-auto w-full max-w-5xl px-4 sm:px-6";

const LARGE_PX = 800;
const SMALL_PX = 400;

/** @param {{ biz: any, large?: boolean }} props */
function BusinessPhoto({ biz, large = false }) {
  return (
    <li className={large ? "col-span-2 md:row-span-2" : ""}>
      <Link href={producerPath(biz) || "/producers"} className="group block rounded-lg focus-ring" data-testid="join-type-businesses-item">
        {/* eslint-disable-next-line @next/next/no-img-element -- REUSES: ProducerCard.jsx, the photo through optimizeCloudinary */}
        <img
          src={optimizeCloudinary(biz.photo, { width: large ? LARGE_PX : SMALL_PX })}
          alt=""
          fetchPriority={large ? "high" : undefined}
          className={`w-full rounded-lg object-cover ${large ? "aspect-[4/3] md:aspect-[5/6]" : "aspect-square"}`}
        />
        <span className="mt-2 block text-sm leading-snug">
          <span className="font-semibold text-text underline-offset-4 group-hover:underline">{biz.name}</span>
          {biz.city ? <span className="block text-fg-muted">{biz.city}</span> : null}
        </span>
      </Link>
    </li>
  );
}

/** Real businesses of this type, by their own photo, each a link to its shop. */
function TypePhotos({ businesses, heading }) {
  const [first, ...rest] = businesses;
  return (
    <section data-testid="join-type-businesses" aria-labelledby="join-type-businesses-heading">
      <ul className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 md:gap-x-4">
        <BusinessPhoto biz={first} large />
        {rest.map((biz) => <BusinessPhoto key={biz.id} biz={biz} />)}
      </ul>
      <p id="join-type-businesses-heading" className="mt-5 border-t border-border pt-3 text-sm text-fg-muted">{heading}</p>
    </section>
  );
}

function TypeHero({ t, tJoin, placement, photos }) {
  return (
    <div className={`${WRAP} grid items-center gap-x-14 gap-y-12 pb-14 pt-10 md:pb-24 md:pt-16 ${photos.length ? "md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : ""}`}>
      <header data-testid="join-type-hero">
        <PageTitle kind="hero" className="text-balance">{t("h1")}</PageTitle>
        <p className="mt-5 max-w-xl leading-relaxed text-text/85 md:text-lg">{t("intro")}</p>
        <p className="mt-7">
          <BusinessCtaLink href="/register/producer" trackPlacement={placement} data-testid="join-type-cta" className={JOIN_CTA}>
            {tJoin("cta")}
            <ArrowRight size={20} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
          </BusinessCtaLink>
        </p>
        <p className="mt-3 text-sm text-fg-muted">{tJoin("trust_hint")}</p>
      </header>
      {photos.length ? <TypePhotos businesses={photos} heading={t("list_heading")} /> : null}
    </div>
  );
}

/** The three points as plain rows, beside a real screen that shows one of them. */
function TypePoints({ t, tShared, screen, sampleLabel }) {
  return (
    <section className="bg-background-alt" data-testid="join-type-points">
      <div className={`${WRAP} grid items-center gap-x-16 gap-y-10 py-14 md:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] md:py-24`}>
        <div>
          <SectionHeading>{tShared("points_heading")}</SectionHeading>
          <ul className="mt-6 divide-y divide-text/15 border-t border-text/15 md:mt-8">
            {JOIN_TYPE_POINTS.map((key) => (
              <li key={key} className="py-5 md:py-6" data-testid="join-type-point">
                <Heading level={3}>{t(`${key}_title`)}</Heading>
                <p className="mt-1 leading-relaxed text-text/85">{t(`${key}_body`)}</p>
              </li>
            ))}
          </ul>
        </div>
        <figure>
          <div className="overflow-hidden rounded-lg border border-border bg-surface-card">
            <Image src={screen.src} width={screen.width} height={screen.height} alt={t("screen_alt")} sizes="(max-width: 768px) 100vw, 336px" className="block h-auto w-full" />
          </div>
          <figcaption className="mt-2 text-xs text-fg-muted">{sampleLabel}</figcaption>
        </figure>
      </div>
    </section>
  );
}

function TypeFaq({ t, tShared }) {
  return (
    <section className="py-14 md:py-24" data-testid="join-type-faq">
      <SectionHeading>{tShared("faq_heading")}</SectionHeading>
      <dl className="mt-6 grid gap-x-14 gap-y-8 md:mt-8 md:grid-cols-2">
        {JOIN_TYPE_FAQ.map((key) => (
          <div key={key} data-testid="join-type-faq-item">
            <dt className="text-lg font-semibold leading-snug">{t(`${key}_q`)}</dt>
            <dd className="mt-2 leading-relaxed text-text/85">{t(`${key}_a`)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-8">
        <Link href="/join" className={LINK_CLASS} data-testid="join-type-back">
          {tShared("more_link")}
          <ArrowRight size={16} aria-hidden="true" className="rtl:rotate-180" />
        </Link>
      </p>
    </section>
  );
}

export default async function JoinTypePage({ params }) {
  const { locale, type } = await params;
  const entry = joinTypeBySlug(type);
  if (!entry) notFound();
  setRequestLocale(locale);
  const [t, tShared, tJoin, businesses] = await Promise.all([
    getTranslations({ locale, namespace: `join_types.${entry.key}` }),
    getTranslations({ locale, namespace: "join_types.shared" }),
    getTranslations({ locale, namespace: "join" }),
    typeBusinesses(entry),
  ]);
  const { photos, logos } = typeShowcase(businesses);
  const placement = `join-type-${entry.slug}`;
  return (
    <div className="min-h-svh bg-background text-text" data-testid={`join-type-${entry.slug}`}>
      <TypeHero t={t} tJoin={tJoin} placement={placement} photos={photos} />
      <TypePoints t={t} tShared={tShared} screen={entry.screen} sampleLabel={tJoin("features.sample_label")} />
      <div className={WRAP}>
        <TypeFaq t={t} tShared={tShared} />
        {photos.length ? null : <BusinessStrip businesses={logos} heading={t("list_heading")} testId="join-type-businesses" />}
        <JoinTypeLinks current={entry.slug} align="start" />
      </div>
      <ClosingCtaBand
        data-testid="join-type-closing"
        title={tJoin("closing.heading")}
        body={tJoin("closing.line")}
        ctaHref="/register/producer"
        ctaLabel={tJoin("cta")}
        ctaPlacement={`${placement}-closing`}
        ctaTestId="join-type-closing-cta"
        meta={tJoin("meta_line")}
        contact
      />
    </div>
  );
}
