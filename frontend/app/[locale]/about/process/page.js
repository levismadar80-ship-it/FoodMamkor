// @ts-check
import { getTranslations } from "next-intl/server";
import AboutProcessClient from "./AboutProcessClient";
import { buildAlternates, buildEntityTitle } from "@/lib/i18n-seo";
import { linkPreview } from "@/lib/share-card-metadata";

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
    ...linkPreview({
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      path: "/about/process",
      locale,
      type: "article",
    }),
    alternates: buildAlternates("/about/process", locale),
  };
}

export default function AboutProcessPage() {
  return <AboutProcessClient />;
}
