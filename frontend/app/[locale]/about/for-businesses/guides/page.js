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
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { indexGuideCards } from "@/lib/owner-guides";
import Heading from "@/components/ui/Heading";
import SampleScreen from "@/components/join/SampleScreen";
import GuideCard from "@/components/GuideCard";
import PageTitle from "@/components/ui/PageTitle";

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
      siteName: brandNameFor(locale),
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
// 8/12/2026: shown in four topic groups (GUIDE_GROUPS), the same as the dashboard.
// 22/12/2026 (Sapir, «כל דף קל למצוא»): the /join explainers (orders, group
// buys, rescue bags) are listed too, as on the dashboard card.

const WRAP = "mx-auto w-full max-w-5xl px-4 sm:px-6";

// MEH-4467: each topic opens with one whole piece of the screen its guides are
// about. On a phone only the first one shows: four pictures would push the
// guides themselves down.
// Decorative: the rows beside it say what each guide holds.
const GROUP_SCREENS = {
  your_page: { src: "/join/shop/bakery-products.webp", width: 800, height: 556 },
  new_customers: { src: "/join/shop/visits.webp", width: 728, height: 872 },
  orders_payment: { src: "/join/for/delivery-yes.webp", width: 653, height: 464 },
  more_ways: { src: "/join/group-buys/price-group.webp", width: 648, height: 754 },
};
const PHONE_GROUP = "your_page";

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function GuidesIndexPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Card strings live in three namespaces (guides, the dashboard card's row
  // titles, the explainers' seo descriptions), so the card paths start at the root.
  const tRoot = await getTranslations({ locale });
  const groups = indexGuideCards();
  const ti = await getTranslations({ locale, namespace: "guides.index" });
  // MEH-4039: the reading-time label lives once, under the dashboard's guides
  // card (client components can't read the server-only `guides` namespace).
  const tm = await getTranslations({ locale, namespace: "dashboard.producer.guides" });
  const tJoin = await getTranslations({ locale, namespace: "join.features" });
  return (
    <section className="bg-background text-text">
      <header className={`${WRAP} pb-10 pt-10 md:pb-16 md:pt-16`}>
        {/* No eyebrow above the heading: it repeated the heading (1/12/2026). */}
        <PageTitle kind="hero" className="text-balance">{ti("heading")}</PageTitle>
        <p className="mt-4 max-w-[31em] text-lg leading-relaxed text-text/90">{ti("intro")}</p>
      </header>

      <div className={`${WRAP} flex flex-col gap-14 pb-14 md:gap-20 md:pb-20`}>
        {groups.map((group) => (
          <section
            key={group.key}
            data-testid={`guides-group-${group.key}`}
            className="grid items-start gap-x-14 gap-y-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]"
          >
            <div>
              {/* The group is the h2; each guide's title is an h3 under it. */}
              <Heading level={2}>{tm(`groups.${group.key}`)}</Heading>
              {GROUP_SCREENS[group.key] ? (
                <SampleScreen screen={GROUP_SCREENS[group.key]} alt="" label={tJoin("sample_label")} className={`mt-7 ${group.key === PHONE_GROUP ? "" : "hidden md:block"}`} />
              ) : null}
            </div>
            <ul className="divide-y divide-border border-y border-border">
              {group.cards.map((g) => (
                <li key={g.slug}>
                  <GuideCard
                    guide={g}
                    href={g.href}
                    minutes={tm("minutes", { minutes: g.readMinutes })}
                    title={tRoot(g.title)}
                    preview={tRoot(g.preview)}
                    headingLevel="h3"
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <footer className="bg-background-alt">
        {/* MEH-2832: questions go to the one contact form, not Instagram
            (Instagram stays in the site footer as social). */}
        <p className={`${WRAP} py-8 text-base text-text/90`} data-testid="guides-footer-question">
          {ti.rich("footer_prefix", {
            link: (chunks) => (
              <Link href="/contact?topic=business" className="underline text-primary">
                {chunks}
              </Link>
            ),
          })}
        </p>
      </footer>
    </section>
  );
}
