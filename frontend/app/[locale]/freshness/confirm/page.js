// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { factsToConfirm } from "@/lib/business-twin-facts";
import { producerPath } from "@/lib/producer-path";
import { ProducerDetailSchema } from "@/lib/schemas";
import { fetchSsrEntity } from "@/lib/ssr-entity-fetch";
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
    return null;
  }
}

/** Her shop's facts, or null (a bad link, a shop not public, a failed read):
 * the question then stands alone, as before. @param {string} token */
async function readShop(token) {
  const id = producerIdOf(token);
  if (!id) return null;
  try {
    return await fetchSsrEntity({ path: "/producers", id, route: "/freshness/confirm", noun: "producer", schema: ProducerDetailSchema, fresh: true });
  } catch {
    return null; // reported by fetchSsrEntity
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
  const shop = await readShop(token);
  const facts = shop ? factsToConfirm(shop, locale === "en" ? "en" : "he", new Date()) : [];
  return (
    <ConfirmClient token={token}>
      {facts.length > 0 ? <ShopFacts facts={facts} href={producerPath(shop)} /> : null}
    </ConfirmClient>
  );
}
