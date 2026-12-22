// @ts-check
/**
 * Module:   about-why-local
 * Purpose:  /about/why-local — static editorial page making the reader-facing
 *           case for choosing local food (5 reasons + "where to start" → CTA).
 *           Copy locked by Sapir (MEH-1289); body namespace `about_why_local`.
 * Touches:  none (server-rendered presentation only).
 * Does NOT: own the footer nav-link (that lives in components/Footer.jsx) nor
 *           the /about cross-link (app/[locale]/about/AboutClient.jsx).
 * Related:  frontend/app/[locale]/about/for-businesses/page.js (same page
 *           pattern — metadata + OG + max-w-3xl container),
 *           frontend/components/GuideArticle.jsx (same prose typography).
 * History:  MEH-1289 (creation, 2026-07-17); MEH-1810 (adds the "מה שמשתנה
 *           בדרך" three-line block between the sections and the CTA).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import EditorialPhoto from "@/components/EditorialPhoto";
import ReadingProgress from "@/components/ReadingProgress";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import SectionHeading from "@/components/ui/SectionHeading";
import { siteOgImageUrl } from "@/lib/og-site-image";
import PageTitle from "@/components/ui/PageTitle";
import ExternalLink from "@/components/ui/ExternalLink";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2597: the mid-article photo sits under this (0-based) section.
const PHOTO_AFTER_SECTION = 1;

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

// The five reasons, in locked order. `rich` marks the one section whose body
// carries the inline evidence link (<nef> → New Economics Foundation study).
const SECTIONS = [
  { heading: "taste_h", body: "taste_body" },
  { heading: "money_h", body: "money_body", rich: true },
  { heading: "fairness_h", body: "fairness_body" },
  { heading: "provenance_h", body: "provenance_body" },
  { heading: "env_h", body: "env_body" },
  { heading: "start_h", body: "start_body" },
];

// MEH-1810: closing block — one h2 (sibling of the SECTIONS h2s, so the h1→h2
// hierarchy is unbroken) over three short lines. Copy locked by Sapir.
const CHANGES_LINES = ["changes_1", "changes_2", "changes_3"];

// MEH-2827 (FinalWhyLocal, Sapir 08/11): the five REASONS get a numeral mark
// in the /about Chapter style; «איפה מתחילים» (the last SECTIONS entry) is
// the turn to the answer, not a sixth reason, so it gets none. Derived, so a
// reason added above it is numbered without touching this line.
const NUMBERED_REASONS = SECTIONS.length - 1;

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function WhyLocalPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "about_why_local" });

  return (
    <>
    <section className="min-h-svh bg-background text-text">
      <article data-testid="why-local-article" className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <ReadingProgress />
        <header className="mb-8 sm:mb-10">
          <PageTitle kind="page" tone="primary" className="mb-5">
            {t("h1")}
          </PageTitle>
          <p className="text-lg sm:text-xl leading-[1.8] text-text/90">
            {t("intro")}
          </p>
        </header>

        <div>
          {SECTIONS.map((s, i) => (
            <section key={s.heading}>
              {i < NUMBERED_REASONS ? (
                <div
                  data-testid="why-local-numeral"
                  aria-hidden="true"
                  className="flex items-center gap-3 mt-10 sm:mt-12 mb-2"
                >
                  <span className="font-body-md text-sm font-semibold text-gold-deep shrink-0">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="h-px flex-1 bg-accent/35" />
                </div>
              ) : null}
              <SectionHeading
                size="content"
                className={`mb-3 text-primary ${i < NUMBERED_REASONS ? "" : "mt-10 sm:mt-12"}`}
              >
                {t(s.heading)}
              </SectionHeading>
              <p className="mb-4 text-base sm:text-lg leading-[1.8] text-text/90">
                {s.rich
                  ? t.rich(s.body, {
                      nef: (chunks) => (
                        <ExternalLink
                          href={NEF_URL}
                          newTab
                          className="underline text-primary hover:opacity-90 focus-ring rounded-sm"
                        >
                          {chunks}
                        </ExternalLink>
                      ),
                    })
                  : t(s.body)}
              </p>
              {/* MEH-2597: one photo mid-article, after the second reason.
                  22/12 (MEH-1130): a listed business's own photo (Farmerim's
                  vegetable crate, site-owned copy under site/) instead of stock. */}
              {i === PHOTO_AFTER_SECTION && (
                <EditorialPhoto
                  src="https://res.cloudinary.com/dfzpscjks/image/upload/v1797959330/site/business-farmerim-crate.jpg"
                  testId="why-local-photo"
                  className="mt-8"
                />
              )}
            </section>
          ))}

          {/* MEH-2827: the three short lines read as a list in one card, not
              three one-line paragraphs. Same keys, same words. */}
          <section>
            <div data-testid="why-local-changes" className="rounded-lg bg-background-alt p-5 mt-10 sm:mt-12">
              <SectionHeading size="content" className="mb-3 text-primary">
                {t("changes_h")}
              </SectionHeading>
              {/* role="list": Tailwind's list-style:none makes Safari/VoiceOver
                  drop the list semantics; this restores "list, 3 items". */}
              <ul role="list" className="grid gap-2.5">
                {CHANGES_LINES.map((line) => (
                  <li key={line} className="flex gap-2.5 text-base sm:text-lg leading-[1.8] text-text/90">
                    <span aria-hidden="true" className="mt-[0.75em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                    <span>{t(line)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>

        <footer data-testid="why-local-sources" className="mt-10 border-t border-border pt-6">
          <p className="text-sm leading-relaxed text-fg-muted">
            {t("sources_prefix")}{" "}
            <ExternalLink
              href={NEF_URL}
              newTab
              className="underline hover:text-primary focus-ring rounded-sm"
            >
              {t("source_sustain")}
            </ExternalLink>{" "}
            (2025) <span aria-hidden="true">·</span>{" "}
            <ExternalLink
              href={COLLECTIVECROP_URL}
              newTab
              className="underline hover:text-primary focus-ring rounded-sm"
            >
              {t("source_collectivecrop")}
            </ExternalLink>{" "}
            (2026)
          </p>
        </footer>
      </article>
    </section>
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
        className="inline-flex items-center gap-2 min-h-[56px] px-9 py-4 bg-background text-primary rounded-lg font-semibold text-lg hover:bg-background-alt transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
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
