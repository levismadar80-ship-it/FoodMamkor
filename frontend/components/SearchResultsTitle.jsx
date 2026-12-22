// @ts-check
/** Purpose: The /producers heading for a text search; says so first when the list is a guess by meaning. */
"use client";
import { useTranslations } from "next-intl";
import PageTitle from "@/components/ui/PageTitle";

/**
 * The /producers heading for a text search (15/12, Baymard «no results page»).
 *
 * The query itself is shown in the search box and in its removable chip, so
 * the heading does not repeat it a third time (Etsy: box + chip; Amazon:
 * box + one «results for» line). When nothing matched the words and the list
 * is a guess by meaning (`related`), the heading says so first, as Amazon's
 * «No results for … Results for related searches» does: a guess shown as a
 * match made a failed search look like a successful one.
 *
 * @param {{ related?: boolean, className?: string }} props
 */
export default function SearchResultsTitle({ related = false, className = "" }) {
  const t = useTranslations("producers.title");
  if (!related) return <PageTitle kind="page" className={className}>{t("search_results")}</PageTitle>;
  return (
    <div className={className} data-testid="producers-search-related">
      <PageTitle kind="page">{t("search_none")}</PageTitle>
      <p className="mt-1 text-sm text-fg-muted">{t("search_related")}</p>
    </div>
  );
}
