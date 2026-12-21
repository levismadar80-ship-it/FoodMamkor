// @ts-check
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { ArrowRight, CheckCircle } from "@phosphor-icons/react/ssr";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import { BusinessStrip, RECENT_MIN, fetchStripOrNull } from "@/components/join/RecentBusinesses";
import JoinTypeLinks from "@/components/join/JoinTypeLinks";
import Heading from "@/components/ui/Heading";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { fetchLandingCategories, landingMetadata } from "@/lib/landing-listing";
import { JOIN_TYPE_FAQ, JOIN_TYPE_POINTS, JOIN_TYPES, joinTypeBySlug, joinTypePath, joinTypeQuery } from "@/lib/join-types";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Module:   join/for/[type]/page
 * Purpose:  One /join page per food type (cakes, bakery, farm, dairy and
 *           eggs, pantry, cooked to order), for owners who search «אתר
 *           הזמנות לעוגות» and never heard of Mehamakor (Sapir 21/12/2026).
 *           Hero → three things the page gives this type → real businesses
 *           of this type already listed → two type questions → closing band.
 * Touches:  GET /categories and GET /producers?category=… (public, cached an
 *           hour); the logo row fails soft and hides under 3 businesses.
 * Does NOT: claim a tool the site lacks (every point maps to an entry in
 *           lib/business-features.js), say whether a licence is required
 *           (open question to Sapir), or repeat the full /join (it links back).
 * Related:  lib/join-types.js · components/join/RecentBusinesses.jsx
 *           (BusinessStrip) · app/[locale]/join/page.js (links here).
 * History:  MEH-4619 (creation, 21/12/2026).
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
  // A type with fewer than RECENT_MIN listed businesses stays out of search
  // results until it has some to show. Only a known count decides: a failed
  // read keeps the page indexable (one API blip must not drop it, MEH-1754).
  const listed = await typeBusinessesOrNull(entry);
  return listed !== null && listed.length < RECENT_MIN ? { ...meta, robots: { index: false, follow: true } } : meta;
}

/** The type's listed businesses; null when the read failed. */
async function typeBusinessesOrNull(entry) {
  try {
    const query = joinTypeQuery(entry, await fetchLandingCategories());
    return query ? await fetchStripOrNull(query) : [];
  } catch {
    return null;
  }
}

/** The type's listed businesses for the logo row; [] when anything fails. */
async function typeBusinesses(entry) {
  return (await typeBusinessesOrNull(entry)) ?? [];
}

const CTA_CLASS =
  "inline-flex items-center justify-center gap-2 rounded-full min-h-[52px] min-w-[200px] px-10 text-lg font-semibold bg-action-primary hover:bg-action-primary-hover active:bg-action-primary-hover text-white border border-transparent transition-colors duration-fast ease-quart focus-ring";
const LINK_CLASS = "inline-flex min-h-touch items-center gap-1 font-semibold text-primary underline underline-offset-4 focus-ring rounded-md";

function TypeHero({ t, tJoin, placement }) {
  return (
    <header className="text-center mb-12 sm:mb-16" data-testid="join-type-hero">
      <p className="text-sm font-medium text-accent mb-3">{tJoin("eyebrow")}</p>
      <PageTitle kind="hero" tone="primary" className="mb-5">
        {t("h1")}
      </PageTitle>
      <p className="text-text/85 leading-relaxed max-w-xl mx-auto mb-8">{t("intro")}</p>
      <BusinessCtaLink href="/register/producer" trackPlacement={placement} data-testid="join-type-cta" className={CTA_CLASS}>
        {tJoin("cta")}
        <ArrowRight size={20} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
      </BusinessCtaLink>
      <p className="text-sm text-fg-muted mt-3">{tJoin("trust_hint")}</p>
    </header>
  );
}

function TypePoints({ t, tShared }) {
  return (
    <section className="mb-14 sm:mb-20" data-testid="join-type-points">
      <SectionHeading className="text-center mb-8">{tShared("points_heading")}</SectionHeading>
      <ul className="grid gap-6 sm:grid-cols-3">
        {JOIN_TYPE_POINTS.map((key) => (
          <li key={key} className="rounded-md border border-border bg-surface p-5" data-testid="join-type-point">
            <CheckCircle size={24} weight="fill" aria-hidden="true" className="text-primary mb-2" />
            <Heading level={3} size={4} className="mb-1">{t(`${key}_title`)}</Heading>
            <p className="text-sm text-text/85 leading-relaxed">{t(`${key}_body`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TypeFaq({ t, tShared }) {
  return (
    <section className="pb-14 sm:pb-20" data-testid="join-type-faq">
      <SectionHeading className="text-center mb-8">{tShared("faq_heading")}</SectionHeading>
      <dl className="space-y-6 max-w-2xl mx-auto">
        {JOIN_TYPE_FAQ.map((key) => (
          <div key={key} data-testid="join-type-faq-item">
            <dt className="font-bold text-text mb-1">{t(`${key}_q`)}</dt>
            <dd className="text-text/85 leading-relaxed">{t(`${key}_a`)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-8 text-center">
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
  const placement = `join-type-${entry.slug}`;
  return (
    <div className="min-h-svh bg-background text-text" data-testid={`join-type-${entry.slug}`}>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16">
        <TypeHero t={t} tJoin={tJoin} placement={placement} />
        <TypePoints t={t} tShared={tShared} />
        <BusinessStrip businesses={businesses} heading={t("list_heading")} testId="join-type-businesses" />
        <TypeFaq t={t} tShared={tShared} />
        <JoinTypeLinks current={entry.slug} />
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
