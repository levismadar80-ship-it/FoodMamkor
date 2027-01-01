// @ts-check
import { getTranslations } from "next-intl/server";
import AboutClient from "./AboutClient";
import { pageUpdated } from "@/lib/page-dates";
import { brandNameFor } from "@/lib/constants";
import { buildOrganizationNode, serializeJsonLd } from "@/lib/seo";
import { buildAlternates, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";
import HubFaq from "@/components/HubFaq";
import LogoStory from "@/components/about/LogoStory";
import { SHOPPER_FAQ } from "@/lib/shopper-faq";
import { DUO_FRONT, DUO_REAR } from "@/lib/about-duo";
import { API_URL } from "@/lib/env";
import { PRODUCER_CACHE } from "@/lib/producer-cache";
import { serverFetch } from "@/lib/server-fetch";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-476 PR 3b1: per-page generateMetadata established the pattern.
// MEH-476 PR 3b2: inline helpers extracted to @/lib/i18n-seo so all 17
// public routes share a single source of truth (was duplicated × 12+).
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo.about" });

  return {
    // title.absolute prevents layout's `%s | ${BRAND_NAME}` template appending
    // (seo.about.title already includes the brand suffix).
    title: { absolute: t("title") },
    description: t("description"),
    openGraph: {
      title: t("og_title"),
      description: t("og_description"),
      type: "article",
      // MEH-740: per-page og:url = self (mirrors #916 terms/privacy).
      url: urlForLocalePath("/about", locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    // MEH-1060 (SEO-10): explicit Twitter card mirroring og (was inheriting the
    // layout's generic site card).
    twitter: {
      card: "summary_large_image",
      title: t("og_title"),
      description: t("og_description"),
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates("/about", locale),
  };
}

const PUBLIC_LISTING_OK = 200;

// A photo credit can remain even when the business is no longer listed.
// Only a confirmed public listing gets a link. A missing listing, rate limit
// or timeout is not proof that its destination exists (link crawl, 28/12/2026).
/** @param {string} slug @returns {Promise<boolean>} */
async function hasVerifiedListing(slug) {
  try {
    const res = await serverFetch(`${API_URL}/producers/by-slug/${slug}`, PRODUCER_CACHE, { timeoutMs: 2500, retries: 0 });
    return res.status === PUBLIC_LISTING_OK;
  } catch {
    // serverFetch reported a failed read; false: the business is not linked as verified
    return false;
  }
}

export default async function AboutPage({ params }) {
  const { locale } = await params;
  const duo = [DUO_REAR.slug, DUO_FRONT.slug];
  const verified = await Promise.all(duo.map((slug) => hasVerifiedListing(slug)));
  return (
    <>
      {/* MEH-2192: /about is the page answer engines open for "who runs this
          site", and it emitted 0 ld+json blocks (measured on production,
          21/10). Same `@id` (`#organization`) as the homepage graph, so this
          is ONE entity referenced from two pages — schema.org's intended
          shape — not a competing second Organization. Server-rendered. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            ...buildOrganizationNode(),
          }),
        }}
      />
      {/* MEH-4459: the date is formatted here, on the server, so the client
          component needs no useLocale (its tests mock next-intl without it). */}
      {/* MEH-4406: the shopper FAQ is a server component (FAQPage JSON-LD in
          the first HTML), handed to the client page as a slot. */}
      <AboutClient verifiedLinks={duo.filter((_, i) => verified.at(i))} updated={pageUpdated("about", locale)} faq={<HubFaq faq={SHOPPER_FAQ} locale={locale} openFirst><LogoStory locale={locale} /></HubFaq>} />
    </>
  );
}
