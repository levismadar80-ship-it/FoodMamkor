// @ts-check
/**
 * Module:   about-why-local
 * Purpose:  /about/why-local — static editorial page making the reader-facing
 *           case for choosing local food (5 reasons + "where to start" → CTA).
 *           Copy locked by Sapir (MEH-1289); body namespace `about_why_local`.
 * Touches:  GET /categories and GET /producers (public, cached an hour) for the
 *           two shops shown; a failed read leaves the text without them.
 * Does NOT: own the footer nav-link (that lives in components/Footer.jsx) nor
 *           the /about cross-link (app/[locale]/about/AboutClient.jsx).
 * Related:  frontend/app/[locale]/about/for-businesses/page.js (same page
 *           pattern — metadata + OG + max-w-3xl container),
 *           frontend/components/GuideArticle.jsx (same prose typography).
 * History:  MEH-1289 (creation, 2026-07-17); MEH-1810 (adds the "מה שמשתנה
 *           בדרך" three-line block between the sections and the CTA); MEH-4467
 *           (real shops and a wide layout instead of a numbered column, 24/12/2026).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import BusinessPhoto, { PHOTO_LARGE_PX } from "@/components/BusinessPhoto";
import EditorialPhoto from "@/components/EditorialPhoto";
import ReadingProgress from "@/components/ReadingProgress";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import { typeBusinessesOrNull } from "@/lib/join-type-listing";
import { joinTypeBySlug } from "@/lib/join-types";
import SectionHeading from "@/components/ui/SectionHeading";
import { siteOgImageUrl } from "@/lib/og-site-image";
import PageTitle from "@/components/ui/PageTitle";
import ExternalLink from "@/components/ui/ExternalLink";

// MEH-1289: external evidence link (body) + the two bottom "sources" links.
const NEF_URL = "https://www.sustainweb.org/blogs/jul25-what-is-local-food/";
const COLLECTIVECROP_URL =
  "https://collectivecrop.com/guides/fresh-picked-vs-supermarket-produce-does-it-matter";

// MEH-476 pattern: per-page generateMetadata (title + OG + twitter +
// per-page hreflang via buildAlternates; og:locale per locale).
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "about_why_local" });
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("meta_title"),
    description: t("meta_description"),
    openGraph: {
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      type: "article",
      url: urlForLocalePath("/about/why-local", locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    twitter: {
      card: "summary_large_image",
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates("/about/why-local", locale),
  };
}

// MEH-1810: closing block — one h2 over three short lines. Copy locked by Sapir.
const CHANGES_LINES = ["changes_1", "changes_2", "changes_3"];

// MEH-4467: the two shops the page shows, by their own photos: a farmer beside
// the title, an egg farm beside «לדעת מאיפה זה בא». Each is the first listed
// business of its type that has a photo, starting from the named shop.
const HERO_SHOP = { type: "farm", slug: "farmerim" };
const PROVENANCE_SHOP = { type: "dairy-eggs", slug: "ilanhalulan" };

const WRAP = "mx-auto w-full max-w-5xl px-4 sm:px-6";
const BODY = "max-w-[31em] text-base leading-[1.8] text-text/90 sm:text-lg";
const SOURCE_LINK = "underline hover:text-primary focus-ring rounded-sm";

/** @param {{ type: string, slug: string }} pick */
async function shopWithPhoto({ type, slug }) {
  const entry = joinTypeBySlug(type);
  const listed = entry ? ((await typeBusinessesOrNull(entry)) ?? []) : [];
  const withPhoto = listed.filter((biz) => biz.photo);
  return withPhoto.find((biz) => biz.slug === slug) ?? withPhoto[0] ?? null;
}

/** One reason: its title and its text; `wide` puts the title beside the text on a wide screen. */
function Reason({ t, name, wide = false, children = null }) {
  return (
    <div className={wide ? "md:grid md:grid-cols-2 md:gap-x-14" : ""}>
      <SectionHeading className="mb-4 text-balance">{t(`${name}_h`)}</SectionHeading>
      <p className={BODY}>{children ?? t(`${name}_body`)}</p>
    </div>
  );
}

function WhyHeader({ t, shop }) {
  return (
    <header className={`${WRAP} grid items-center gap-x-16 gap-y-10 pb-14 pt-10 md:pb-24 md:pt-16 ${shop ? "md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]" : ""}`}>
      <div>
        <PageTitle kind="hero">{t("h1")}</PageTitle>
        <p className="mt-5 max-w-[31em] text-lg leading-[1.8] text-text/90 sm:text-xl">{t("intro")}</p>
      </div>
      {shop ? (
        <BusinessPhoto biz={shop} width={PHOTO_LARGE_PX} priority imgClassName="aspect-[4/3] md:aspect-[4/5]" data-testid="why-local-shop" />
      ) : null}
    </header>
  );
}

/** «מה שמשתנה בדרך»: three short lines as a list in one card (MEH-2827). */
function Changes({ t }) {
  return (
    <div data-testid="why-local-changes" className="rounded-lg bg-background-alt p-5 sm:p-7">
      <SectionHeading size="content" className="mb-3 text-primary">{t("changes_h")}</SectionHeading>
      {/* role="list": Tailwind's list-style:none makes Safari/VoiceOver
          drop the list semantics; this restores "list, 3 items". */}
      <ul role="list" className="grid gap-2.5">
        {CHANGES_LINES.map((line) => (
          <li key={line} className="flex gap-2.5 text-base leading-[1.8] text-text/90 sm:text-lg">
            <span aria-hidden="true" className="mt-[0.75em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            <span>{t(line)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Sources({ t }) {
  return (
    <footer data-testid="why-local-sources" className={`${WRAP} pb-12`}>
      <div className="border-t border-border pt-6">
        <p className="max-w-[31em] text-sm leading-relaxed text-fg-muted">
          {t("sources_prefix")}{" "}
          <ExternalLink href={NEF_URL} newTab className={SOURCE_LINK}>{t("source_sustain")}</ExternalLink>{" "}
          (2025) <span aria-hidden="true">·</span>{" "}
          <ExternalLink href={COLLECTIVECROP_URL} newTab className={SOURCE_LINK}>{t("source_collectivecrop")}</ExternalLink>{" "}
          (2026)
        </p>
      </div>
    </footer>
  );
}

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function WhyLocalPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, heroShop, provenanceShop] = await Promise.all([
    getTranslations({ locale, namespace: "about_why_local" }),
    shopWithPhoto(HERO_SHOP),
    shopWithPhoto(PROVENANCE_SHOP),
  ]);
  const studyLink = (/** @type {import("react").ReactNode} */ chunks) => (
    <ExternalLink href={NEF_URL} newTab className="underline text-primary hover:opacity-90 focus-ring rounded-sm">
      {chunks}
    </ExternalLink>
  );

  return (
    <>
    <div className="min-h-svh bg-background text-text">
      <article data-testid="why-local-article">
        <ReadingProgress />
        <WhyHeader t={t} shop={heroShop} />

        <section className={`${WRAP} pb-14 md:pb-24`}>
          <Reason t={t} name="taste" wide />
        </section>

        {/* MEH-2597: the market photo stays inside the second reason. */}
        <section className={`${WRAP} grid items-center gap-x-14 gap-y-8 pb-14 md:grid-cols-[minmax(0,7fr)_minmax(0,6fr)] md:pb-24`}>
          <EditorialPhoto
            src="https://res.cloudinary.com/dfzpscjks/image/upload/v1782159035/events/hero-market.jpg"
            testId="why-local-photo"
          />
          <Reason t={t} name="money">{t.rich("money_body", { nef: studyLink })}</Reason>
        </section>

        {/* One sentence, so it is set as the page's own large line. */}
        <section className="bg-background-alt" data-testid="why-local-fairness">
          <div className={`${WRAP} py-14 md:py-24`}>
            <SectionHeading size="content" className="text-primary">{t("fairness_h")}</SectionHeading>
            <p className="mt-4 max-w-[20ch] font-headline-lg text-headline-lg font-bold leading-tight text-balance md:text-headline-display">
              {t("fairness_body")}
            </p>
          </div>
        </section>

        <section className={`${WRAP} grid items-center gap-x-16 gap-y-10 py-14 md:py-24 ${provenanceShop ? "md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]" : ""}`}>
          <Reason t={t} name="provenance" />
          {provenanceShop ? (
            <BusinessPhoto biz={provenanceShop} width={PHOTO_LARGE_PX} imgClassName="aspect-[4/3] object-top md:aspect-[4/5]" data-testid="why-local-shop" />
          ) : null}
        </section>

        <section className={`${WRAP} pb-14 md:pb-24`}>
          <Reason t={t} name="env" wide />
        </section>

        <section className={`${WRAP} grid items-start gap-x-16 gap-y-10 pb-14 md:grid-cols-2 md:pb-20`}>
          <Reason t={t} name="start" />
          <Changes t={t} />
        </section>

        <Sources t={t} />
      </article>
    </div>
    {/* MEH-2827: the ending is a full-green band with the page's one CTA,
        running straight into the footer (data-meets-footer, MEH-2487) — the
        same cream-on-green button as the /about close. Not ClosingCtaBand:
        that band is for BUSINESS calls to action (title + BusinessCtaLink),
        and this one is a consumer link to /map with no title. MEH-2634: /map,
        not /producers — the copy says «באזור שלכם». */}
    <section data-meets-footer className="bg-primary text-background py-12 text-center">
      {/* Padded container (as the /about close): without it the button sat
          flush to both screen edges once a longer label (en) wrapped at 375. */}
      <div className="max-w-2xl mx-auto px-4">
      <Link
        href="/map"
        data-testid="why-local-cta"
        className="inline-flex items-center gap-2 min-h-[56px] px-9 py-4 bg-background text-primary rounded-lg font-semibold text-lg hover:bg-background-alt transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
      >
        {t("cta")}
        {/* Forward arrow: points left in Hebrew, flips to point right in English. */}
        <ArrowLeft size={20} aria-hidden="true" className="ltr:rotate-180" />
      </Link>
      </div>
    </section>
    </>
  );
}
