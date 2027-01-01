// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { readShopFacts } from "@/lib/shop-facts-server";
import ConfirmClient from "./ConfirmClient";
import ShopFacts from "./ShopFacts";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// Page freshness: landing for the «כן, הכול נכון» link in the monthly owner
// email. REUSES: app/[locale]/unsubscribe/weekly/page.js — a utility page
// reached only from an email, kept out of the index (it carries a token).

/**
 * The business the link is about. Read, not verified: it only picks which
 * PUBLIC shop to list, and the confirm itself checks the signature.
 * @param {string} token @returns {string | null}
 */
function producerIdOf(token) {
  try {
    const id = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))?.producer_id;
    return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch {
    // a token that is not a JWT: no business id, and the server checks the token itself
    return null;
  }
}

/** @param {{ params: Promise<{ locale: string }> }} props */
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "page_freshness" });
  return {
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
export default async function PageFreshnessConfirmPage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const token = typeof sp?.token === "string" ? sp.token : "";
  const id = producerIdOf(token);
  const shop = id ? await readShopFacts(id, locale) : null;
  return (
    <ConfirmClient token={token}>
      {shop ? <ShopFacts facts={shop.facts} href={shop.href} /> : null}
    </ConfirmClient>
  );
}
