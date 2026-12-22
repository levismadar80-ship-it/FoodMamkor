// @ts-check
import { getTranslations } from "next-intl/server";
import AboutProcessClient from "./AboutProcessClient";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-534: S11 "תהליך הקבלה" Direction D — standalone editorial process page.
// Server wrapper mirrors the about/page.js shape (MEH-739 / login MEH-658
// precedent): metadata strings resolve from the page's own `process` namespace
// so /about/process carries a self-canonical URL + per-locale title.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "process.meta" });

  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("title"),
    description: t("description"),
    openGraph: {
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      type: "article",
      url: urlForLocalePath("/about/process", locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates("/about/process", locale),
  };
}

export default function AboutProcessPage() {
  return <AboutProcessClient />;
}
