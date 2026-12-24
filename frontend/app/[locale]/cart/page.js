// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import CartClient from "./CartClient";
import { emptyPageBusinesses } from "@/lib/empty-page-businesses-ssr";
import { buildAlternates } from "@/lib/i18n-seo";

// The carts live in this browser only: nothing to prerender per visitor. The
// businesses an empty cart offers are the same for everyone, so the server
// reads them: without them the heading was drawn and then removed.
// MEH-4069 follow-up (14/12/2026): server wrapper for metadata (the
// my-orders pattern). A personal page: not indexed.
// The list above is read on the server, so this route may wait for it, as
// /group-buys does (cacheComponents refuses the read in a prerender otherwise).
export const instant = false;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "cart" });
  return {
    title: t("title"),
    alternates: buildAlternates("/cart", locale),
    robots: { index: false, follow: false },
  };
}

export default async function CartPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CartClient initialBusinesses={await emptyPageBusinesses("order")} />;
}
