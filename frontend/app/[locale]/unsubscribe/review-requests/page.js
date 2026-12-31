// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import UnsubscribeClient from "./UnsubscribeClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// Refs MEH-4069: landing for the «להפסקת מיילים שמבקשים ביקורת» link in the
// «איך היה?» email. REUSES: unsubscribe/cart-reminders/page.js — a
// utility page reached only from an email, kept out of the index (no SEO
// value, carries a token in the query string).

/** @param {{ params: Promise<{ locale: string }> }} props */
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "review_request_unsubscribe" });
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("meta_title"),
    robots: { index: false, follow: false },
  };
}

/**
 * @param {{
 *   params: Promise<{ locale: string }>,
 *   searchParams: Promise<Record<string, string | string[] | undefined>>,
 * }} props
 */
export default async function ReviewRequestsUnsubscribePage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const token = typeof sp?.token === "string" ? sp.token : "";
  return <UnsubscribeClient token={token} />;
}
