// @ts-check
import { getTranslations } from "next-intl/server";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import { getHubCount, hubRobots } from "@/lib/listing-supply";
import { siteOgImageUrl } from "@/lib/og-site-image";
import HubTop from "../HubTop";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2984: ISR, like /group-buys — no longer `force-dynamic` (MEH-2878).
// That flag was there because EventsClient read useSearchParams() inside a
// <Suspense>, which on a static route renders only in the browser and drops
// the H1 from the cached HTML. EventsClient now reads the query in a mount
// effect, so the whole page (H1 included) is in the server HTML, and a
// static page can be prefetched by the hub tabs — no whole-page loader when
// arriving from /group-buys or /rescue. generateMetadata's supply count
// revalidates hourly (lib/listing-supply.js).
// DO NOT add useSearchParams back to EventsClient without re-reading this.

// MEH-739: per-locale hreflang + self canonical via buildAlternates (was a
// hand-built single-canonical entry with no hreflang languages map).
// MEH-475 Wave 6: metadata strings → seo.events.* (was hardcoded HE). Refs MEH-476.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo.events" });
  // MEH-2369: a hub that is KNOWN to be empty is noindex (an empty listing
  // reads to Google as a soft 404); an unknown count stays indexable.
  const robots = hubRobots(await getHubCount("events"));
  return {
    ...(robots ? { robots } : {}),
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("title"),
    description: t("description"),
    openGraph: {
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      type: "website",
      // MEH-740: per-page og:url = self (mirrors #916 terms/privacy).
      url: urlForLocalePath("/events", locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      // Next.js replaces openGraph object on override — re-declare image.
      images: [siteOgImageUrl(locale)],
    },
    // MEH-1060 (SEO-10): explicit Twitter card mirroring og (was inheriting the
    // layout's generic site card).
    twitter: {
      card: "summary_large_image",
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates("/events", locale),
  };
}

// MEH-3463: the hub itself (hero, tab row, filters, list) is rendered once by
// the shared (whats-on)/layout.js, which reads the tab from the URL. This page
// only owns the route and its metadata, so a tab switch is a real Next
// navigation that keeps the layout mounted — and Next retitles the document.
// MEH-4338: it renders the hub's top marker, which the layout places above the
// hub, so a navigation in lands at the top (null left Next nothing to scroll to).
export default function EventsPage() {
  return <HubTop />;
}
