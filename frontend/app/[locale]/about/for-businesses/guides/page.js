// @ts-check
/**
 * Module:   guides-index
 * Purpose:  Index page for the 3 onboarding guides linked from the
 *           Day-2 / Day-5 / Day-10 follow-up emails (MEH-539). Each
 *           card links to /about/for-businesses/guides/{slug}.
 * Touches:  none.
 * Does NOT: render guide bodies (each guide has its own page.js).
 * Related:  backend/app/services/onboarding_followup.py (the email
 *           bodies that link here), frontend/components/GuideArticle.jsx.
 * History:  MEH-539 (creation, 2026-05-16) — Phase 2D of MEH-615.
 *           MEH-475 PR-C4b/chunk-5 (i18n, 2026-05-20) — GUIDES + chrome
 *           wired to `guides.index.*` + per-guide title keys.
 */
import { Link } from "@/i18n/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BRAND_NAME } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { BUSINESS_GUIDES } from "@/lib/owner-guides";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-476 PR 3b2: per-page hreflang via buildAlternates; og:locale per locale.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations("guides.index");
  const title = t("meta_title");
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title,
    description: t("meta_description"),
    openGraph: {
      title: buildEntityTitle(title, locale),
      description: t("og_description"),
      type: "website",
      siteName: BRAND_NAME,
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)], // MEH-2590: not inherited from the layout
    },
    alternates: buildAlternates("/about/for-businesses/guides", locale),
  };
}

// MEH-821: brand colors via canonical ADR-019 token classes (text-primary,
// text-primary-dark, text-text, text-accent, bg-background, border-border) —
// was module-scope hex consts + inline style props.

// 29/11/2026: the list moved to lib/owner-guides.js, shared with the
// dashboard's «מדריכים» group. The reviews guide joined as the fourth.
const GUIDES = BUSINESS_GUIDES;

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function GuidesIndexPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides" });
  const ti = await getTranslations({ locale, namespace: "guides.index" });
  // MEH-4039: the reading-time label lives once, under the dashboard's guides
  // card (client components can't read the server-only `guides` namespace).
  const tm = await getTranslations({ locale, namespace: "dashboard.producer.guides" });
  return (
    // MEH-2827 (FinalGuides): no min-h-screen and a short bottom pad, so no
    // empty band is left between the last card and the site footer.
    <section className="bg-background text-text">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-2">
        <header className="mb-10 sm:mb-14">
          <p className="text-xs sm:text-sm mb-3 text-accent">
            {ti("eyebrow")}
          </p>
          <h1 className="font-headline-lg mb-4 text-primary-dark text-[clamp(28px,6vw,44px)] leading-[1.15] font-black">
            {ti("heading")}
          </h1>
          <p className="text-lg sm:text-lg leading-relaxed text-text/90">
            {ti("intro")}
          </p>
        </header>

        <ul className="flex flex-col gap-5">
          {GUIDES.map((g) => (
            <li key={g.slug}>
              <Link
                href={`/about/for-businesses/guides/${g.slug}`}
                className="block rounded-lg border border-border bg-surface-card p-5 sm:p-6 transition focus-visible:outline-none focus-visible:ring-2"
              >
                <p className="text-2xs sm:text-xs mb-2 text-accent">
                  {tm("minutes", { minutes: g.readMinutes })}
                </p>
                <h2 className="font-headline-md mb-2 text-primary-dark text-xl font-bold">
                  {t(`${g.nsKey}.title`)}
                </h2>
                <p className="text-base sm:text-base leading-relaxed mb-3 text-text/90">
                  {t(g.cardKey)}
                </p>
                <span className="inline-flex items-center gap-2 text-sm text-primary font-semibold">
                  {ti("cta")}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <footer className="mt-8 rounded-lg bg-background-alt p-5">
          {/* MEH-2832: questions go to the one contact form, not Instagram
              (Instagram stays in the site footer as social). */}
          <p className="text-base text-text/90" data-testid="guides-footer-question">
            {ti.rich("footer_prefix", {
              link: (chunks) => (
                <Link href="/contact?topic=business" className="underline text-primary">
                  {chunks}
                </Link>
              ),
            })}
          </p>
        </footer>
      </div>
    </section>
  );
}
