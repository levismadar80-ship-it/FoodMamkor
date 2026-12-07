// @ts-check
import { getTranslations } from "next-intl/server";
import FavoritesClient from "./FavoritesClient";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, OG_LOCALE } from "@/lib/i18n-seo";
import { GUEST_TO_LOGIN_SCRIPT } from "@/lib/guest-to-login-inline";
import { siteOgImageUrl } from "@/lib/og-site-image";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-641 PR-B: server-wrapper pattern (MEH-658 precedent) — client
// components can't export metadata; the wrapper supplies SEO while
// FavoritesClient.jsx keeps the "use client" authenticated dashboard untouched.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo.favorites" });

  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("title"),
    description: t("description"),
    openGraph: {
      title: t("og_title"),
      description: t("og_description"),
      type: "website",
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates("/favorites", locale),
    // MEH-641: authenticated route — not indexable, but hreflang preserved for cross-locale signal
    robots: { index: false, follow: false },
  };
}

export default function FavoritesPage() {
  return (
    <>
      {/* MEH-2233: a guest leaves for /login as soon as this HTML is parsed. */}
      <script dangerouslySetInnerHTML={{ __html: GUEST_TO_LOGIN_SCRIPT }} />
      <FavoritesClient />
    </>
  );
}
