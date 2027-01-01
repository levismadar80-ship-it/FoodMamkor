// @ts-check
import { notFoundMetadata } from "@/lib/not-found-metadata";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { ArrowRight } from "@phosphor-icons/react/ssr";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import { BusinessStrip } from "@/components/join/RecentBusinesses";
import SampleScreen, { SHOP_SCREENS } from "@/components/join/SampleScreen";
import JoinTypeLinks from "@/components/join/JoinTypeLinks";
import Heading from "@/components/ui/Heading";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { landingMetadata } from "@/lib/landing-listing";
import { isJoinTypeIndexable, typeBusinessesOrNull } from "@/lib/join-type-listing";
import { JOIN_TYPE_POINTS, JOIN_TYPES, joinTypeBySlug, joinTypeFaq, joinTypePath } from "@/lib/join-types";
import { JOIN_CTA } from "@/components/join/join-cta";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { uiNames } from "@/components/ui/UiNames";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Module:   join/for/[type]/page
 * Purpose:  One /join page per type (cakes, bakery, farm, dairy and eggs,
 *           pantry, cooked to order, food workshops), for owners who search «אתר
 *           הזמנות לעוגות» and never heard of Mehamakor (Sapir 21/12/2026).
 *           Title beside a sample of such a shop → three things the page gives
 *           → two type questions, three for workshops → the logos of listed businesses → the
 *           other types → closing band.
 * Touches:  GET /categories and GET /producers?category=… or ?experience=true (public, cached an
 *           hour); the logo row fails soft and hides under 3 businesses.
 * Does NOT: claim a tool the site lacks (every point maps to an entry in
 *           lib/business-features.js), say whether a licence is required
 *           (open question to Sapir), or repeat the full /join (it links back).
 * Related:  lib/join-types.js · components/join/RecentBusinesses.jsx
 *           (BusinessStrip) · app/[locale]/join/page.js (links here).
 * History:  MEH-4619 (creation, 21/12/2026); MEH-4467 (a sample shop beside the
 *           title instead of three boxes, 24/12/2026).
 */

export function generateStaticParams() {
  return JOIN_TYPES.map((t) => ({ type: t.slug }));
}

export async function generateMetadata({ params }) {
  const { locale, type } = await params;
  const entry = joinTypeBySlug(type);
  // Without its own metadata an unknown address kept the home page's title
  // and «index, follow» beside the 404.
  if (!entry) return notFoundMetadata(locale);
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
// The arrow already says it is a link, so no line under it.
const ARROW_LINK_CLASS = LINK_CLASS.replace("underline underline-offset-4", "no-underline hover:underline focus-visible:underline underline-offset-4");
const WRAP = "mx-auto w-full max-w-5xl px-4 sm:px-6";

/** What stands beside the title: the screen that shows this type's shop. */
function HeroPicture({ entry, t, tJoin }) {
  const label = tJoin("features.sample_label");
  const shop = entry.hero === "shop";
  const own = typeof entry.hero === "object";
  return (
    <SampleScreen
      screen={shop ? SHOP_SCREENS.bakery : own ? entry.hero : entry.screen}
      alt={shop ? tJoin("features.media_alt.bakery") : t(own ? "hero_alt" : "screen_alt")}
      note={entry.ownerScreen && !own ? t("screen_note") : undefined}
      label={label}
      priority
      testId="join-type-picture"
    />
  );
}

// `entry.page` (ADR-049): a workshop host has a page, not a shop, so four shared lines have a version of their own.
function TypeHero({ entry, t, tJoin, placement }) {
  return (
    <div className={`${WRAP} grid items-center gap-x-16 gap-y-12 pb-14 pt-10 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:pb-24 md:pt-16`}>
      <header data-testid="join-type-hero">
        <PageTitle kind="hero" className="text-balance">{t("h1")}</PageTitle>
        <p className="mt-5 max-w-[31em] leading-relaxed text-text/85 md:text-lg">{t("intro")}</p>
        <p className="mt-7">
          <BusinessCtaLink href="/register/producer" trackPlacement={placement} data-testid="join-type-cta" className={JOIN_CTA}>
            {entry.page ? t("cta") : tJoin("cta")}
            <ArrowRight size={20} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
          </BusinessCtaLink>
        </p>
        <p className="mt-3 text-sm text-fg-muted">{entry.page ? t("trust_hint") : tJoin("trust_hint")}</p>
      </header>
      <HeroPicture entry={entry} t={t} tJoin={tJoin} />
    </div>
  );
}

/** The three points: rows beside the type's screen, or three columns when the title already has it. */
function TypePoints({ entry, t, tShared, sampleLabel }) {
  const beside = Boolean(entry.hero);
  return (
    <section className="bg-background-alt" data-testid="join-type-points">
      <div className={`${WRAP} py-14 md:py-24 ${beside ? "grid items-center gap-x-16 gap-y-10 md:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]" : ""}`}>
        <div>
          <SectionHeading>{entry.page ? t("points_heading") : tShared("points_heading")}</SectionHeading>
          <ul className={`mt-6 md:mt-8 ${beside ? "divide-y divide-text/15 border-t border-text/15" : "grid gap-x-10 md:grid-cols-3"}`}>
            {JOIN_TYPE_POINTS.map((key) => (
              <li key={key} className={`py-5 ${beside ? "md:py-6" : "border-t border-text/15"}`} data-testid="join-type-point">
                <Heading level={3}>{t(`${key}_title`)}</Heading>
                <p className="mt-1 max-w-[31em] leading-relaxed text-text/85">{uiNames(t(`${key}_body`))}</p>
              </li>
            ))}
          </ul>
        </div>
        {beside ? <SampleScreen screen={entry.screen} alt={t("screen_alt")} label={sampleLabel} note={entry.ownerScreen ? t("screen_note") : undefined} /> : null}
      </div>
    </section>
  );
}

function TypeFaq({ t, tShared, tPricing, keys, values }) {
  // Three questions: the long third one opens the second column, in DOM order.
  const three = keys.includes("q3");
  return (
    <section className="py-14 md:py-24" data-testid="join-type-faq">
      <SectionHeading>{tShared("faq_heading")}</SectionHeading>
      <dl className={`mt-6 md:mt-8 ${three ? "gap-x-14 md:columns-2" : "grid gap-x-14 gap-y-8 md:grid-cols-2"}`}>
        {keys.map((key) => (
          <div key={key} className={!three ? undefined : key === "q3" ? "md:break-before-column" : "mb-8 break-inside-avoid"} data-testid="join-type-faq-item">
            <dt className="text-lg font-semibold leading-snug">{t(`${key}_q`)}</dt>
            <dd className="mt-2 max-w-[31em] leading-relaxed text-text/85">
              {key === "q3" ? tPricing("workshop_cost", values) : uiNames(t(`${key}_a`))}
              {key === "q3" && (
                <span className="block">
                  <Link href={PRICING_PATH} className={LINK_CLASS} data-testid="join-type-pricing">{tPricing("link_full")}</Link>
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-8">
        <Link href="/join" className={ARROW_LINK_CLASS} data-testid="join-type-back">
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
  const [t, tShared, tJoin, tPricing, values, businesses] = await Promise.all([
    getTranslations({ locale, namespace: `join_types.${entry.key}` }),
    getTranslations({ locale, namespace: "join_types.shared" }),
    getTranslations({ locale, namespace: "join" }),
    getTranslations({ locale, namespace: "pricing" }),
    pricingCopyValuesToday(),
    typeBusinesses(entry),
  ]);
  const placement = `join-type-${entry.slug}`;
  return (
    <div className="min-h-svh bg-background text-text" data-testid={`join-type-${entry.slug}`}>
      <TypeHero entry={entry} t={t} tJoin={tJoin} placement={placement} />
      <TypePoints entry={entry} t={t} tShared={tShared} sampleLabel={tJoin("features.sample_label")} />
      <div className={WRAP}>
        <TypeFaq t={t} tShared={tShared} tPricing={tPricing} keys={joinTypeFaq(entry)} values={values} />
        <BusinessStrip businesses={businesses} heading={t("list_heading")} testId="join-type-businesses" />
        <JoinTypeLinks current={entry.slug} align="start" />
      </div>
      <ClosingCtaBand
        data-testid="join-type-closing"
        title={tJoin("closing.heading")}
        body={tJoin("closing.line")}
        ctaHref="/register/producer"
        ctaLabel={entry.page ? t("cta") : tJoin("cta")}
        ctaPlacement={`${placement}-closing`}
        ctaTestId="join-type-closing-cta"
        meta={entry.page ? t("meta_line") : tJoin("meta_line")}
        contact
      />
    </div>
  );
}
