// @ts-check
"use client";

/**
 * When something happened, in an admin list: the day, then the hour.
 *
 * Two pieces, each kept whole and in its own direction. As one string
 * («25.12.2026, 10:07») the comma landed before the date on a right-to-left row.
 */

import { useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";

/** @param {{ value?: string | null }} props the ISO time; «—» when there is none */
export default function AdminStamp({ value }) {
  const locale = useLocale();
  if (!value) return <>—</>;
  return (
    <time dateTime={value} className="inline-flex flex-wrap gap-x-2">
      <bdi dir="ltr">{formatEventDate(value, locale, { day: "numeric", month: "numeric", year: "numeric" })}</bdi>{" "}
      <bdi dir="ltr">{formatEventDate(value, locale, { timeStyle: "short" })}</bdi>
    </time>
  );
}
