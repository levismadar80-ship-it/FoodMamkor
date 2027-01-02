// @ts-check
import { setRequestLocale } from "next-intl/server";
import SurpriseDeck from "@/components/surprise/SurpriseDeck";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";

// Not indexed: its cards are dealt anew in each browser, so there is no page to find.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildNoindexPageMetadata(locale, { namespace: "seo.surprise", path: "/surprise" });
}

export default async function SurprisePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <SurpriseDeck />;
}
