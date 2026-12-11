// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import HolidayHoursConfirmClient from "./HolidayHoursConfirmClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-4568: landing for the links in the pre-holiday hours email
// («פתוחים כרגיל» / «סגורים בחג» / «לא לשלוח לי תזכורות לפני חג»).
// REUSES: app/[locale]/freshness/confirm/page.js — a utility page reached only
// from an email, kept out of the index (it carries a token).

/** @type {readonly ("as_usual" | "closed" | "stop")[]} */
const CHOICES = ["as_usual", "closed", "stop"];

/** @param {{ params: Promise<{ locale: string }> }} props */
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "producer.holiday_hours" });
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
export default async function HolidayHoursConfirmPage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const token = typeof sp?.token === "string" ? sp.token : "";
  const raw = typeof sp?.choice === "string" ? sp.choice : "";
  const choice = CHOICES.find((option) => option === raw);
  return <HolidayHoursConfirmClient token={choice ? token : ""} choice={choice ?? "as_usual"} />;
}
