// @ts-check
"use client";
/**
 * Module:   ListCount
 * Purpose:  «34 בתי עסק» at the head of a list. While only part of the list is on
 *           the page, a wide screen says «מוצגים 24 מתוך 34 בתי עסק»; a phone, where
 *           the view switch stands beside it, keeps the short words.
 * Does NOT: decide when there is a count to show.
 * Related:  components/BusinessListBar.jsx.
 * History:  MEH-4467 (home and /producers wrote the choice twice).
 */
import { useTranslations } from "next-intl";

/** @param {{ loaded: number, total: number }} props */
export default function ListCount({ loaded, total }) {
  const t = useTranslations("producers.discovery");
  const all = t("result_count", { count: total });
  if (loaded >= total) return all;
  return (
    <>
      <span className="md:hidden">{all}</span>
      <span className="max-md:hidden">{t("showing_count", { loaded, total })}</span>
    </>
  );
}
