// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import OwnerUnsubscribeClient from "./OwnerUnsubscribeClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// Notifications audit 10/12/2026: landing for the «להפסקת…» link at the end
// of every non-transactional email to a business (backend
// services/owner_email_prefs.py). REUSES: unsubscribe/weekly/page.js — a
// utility page reached only from an email, kept out of the index.

/** @param {{ params: Promise<{ locale: string }> }} props */
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const tMeta = await getTranslations({ locale, namespace: "owner_email_unsubscribe" });
  return {
    title: tMeta("meta_title"),
    robots: { index: false, follow: false },
  };
}

/**
 * @param {{
 *   params: Promise<{ locale: string }>,
 *   searchParams: Promise<Record<string, string | string[] | undefined>>,
 * }} props
 */
export default async function OwnerEmailUnsubscribePage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const token = typeof sp?.token === "string" ? sp.token : "";
  const kind = typeof sp?.kind === "string" ? sp.kind : "";
  return <OwnerUnsubscribeClient token={token} kind={kind} />;
}
