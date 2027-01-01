// @ts-check
import BusinessLink from "@/components/BusinessLink";
import { getTranslations, setRequestLocale } from "next-intl/server";

import MapClient from "./MapClient";
import { fetchChipGate } from "@/lib/chip-gate-ssr";
import { fetchProducersForSSR } from "@/lib/map-ssr-producers";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { REGION_KEYS } from "@/lib/region-pages";
import { cityLabelFor } from "@/lib/city-label-server";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-476 PR 3b2: was static metadata const with hardcoded HE. Now per-locale
// via seo.map.* keys + buildAlternates for hreflang/canonical.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo.map" });
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("title"),
    description: t("description"),
    openGraph: {
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      type: "website",
      // MEH-740: per-page og:url = self (mirrors #916 terms/privacy).
      url: urlForLocalePath("/map", locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      // Include the shared OG image — Next.js REPLACES (not merges) the
      // openGraph object when overridden, so we have to re-declare the
      // image here or social previews will have no image.
      images: [siteOgImageUrl(locale)],
    },
    // MEH-1060 (SEO-10): explicit Twitter card mirroring og so the page no
    // longer inherits the layout's generic site card (Next.js REPLACES twitter
    // on override, same as openGraph).
    twitter: {
      card: "summary_large_image",
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates("/map", locale),
  };
}

export default async function MapPage({ params }) {
  // MEH-3628: the locale is passed explicitly and set for the request, as on
  // /rescue (MEH-3049). getTranslations() with no locale fell back to
  // headers(), which made /map render per request (ƒ): it could not be
  // prefetched, so every tap on «מפה» showed the full-page logo loader.
  const { locale } = await params;
  setRequestLocale(locale);
  // MEH-473: page-level metadata translation deferred to Wave 6 (SEO).
  // sr-only nav strings are functional UI, translated here.
  // MEH-4109: the counts of the count-gated chips («הזמנה במהמקור» and the
  // rest), so the chip row is in the server HTML. The page is regenerated
  // hourly; the browser's own snapshot still has the last word.
  // MEH-4467: the translator and both fetches are independent.
  const [t, producers, chipGate] = await Promise.all([
    getTranslations({ locale }),
    fetchProducersForSSR(),
    fetchChipGate(3600),
  ]);
  const regionNames = Object.fromEntries(REGION_KEYS.map((key) => [key, t(`region_pages.regions.${key}`)]));

  return (
    <>
      {/* The region names live in a namespace only the server reads, so they come as a prop. */}
      <MapClient initialChipGate={chipGate} regionNames={regionNames} />

      {/*
        MEH-151 — SSR producer index for Googlebot.
        sr-only: position:absolute 1×1px, zero layout impact → no CLS.
        Googlebot indexes sr-only content that carries real semantic value
        (producer names + cities are legitimate navigation content).
        The interactive map already covers the viewport for JS users.
      */}
      <nav className="sr-only" aria-label={t("map.page.aria.business_list")}>
        <h2>{t("map.page.heading_ssr")}</h2>
        <ul>
          {producers.map((p) => (
            <li key={p.id}>
              {/* The same shops are cards in the sheet: without this, Tab went through each a second time, unseen. */}
              <BusinessLink href={`/${p.slug}`} tabIndex={-1}>
                {p.name}{p.city ? ` | ${cityLabelFor(locale, p.city)}` : ""}
              </BusinessLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
