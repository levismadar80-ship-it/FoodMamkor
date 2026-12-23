// @ts-check
import { getTranslations } from "next-intl/server";
import CartClient from "./CartClient";
import { buildAlternates } from "@/lib/i18n-seo";

// The carts live in this browser only: nothing to prerender per visitor.
// MEH-4069 follow-up (14/12/2026): server wrapper for metadata (the
// my-orders pattern). A personal page: not indexed.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "cart" });
  return {
    title: t("title"),
    alternates: buildAlternates("/cart", locale),
    robots: { index: false, follow: false },
  };
}

export default function CartPage() {
  return <CartClient />;
}
