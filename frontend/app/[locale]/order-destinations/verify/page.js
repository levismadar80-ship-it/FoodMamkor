// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import VerifyClient from "./VerifyClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-4432: the link in the email a business's added address gets, so the
// person on it confirms they want the business's orders (ADR-045 §2).
// REUSES: newsletter/confirm/page.js — reached only from an email, kept out
// of the index (carries a token in the query string).

/** @param {{ params: Promise<{ locale: string }> }} props */
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "order_destination_verify" });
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
export default async function OrderDestinationVerifyPage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const token = typeof sp?.token === "string" ? sp.token : "";
  return <VerifyClient token={token} />;
}
