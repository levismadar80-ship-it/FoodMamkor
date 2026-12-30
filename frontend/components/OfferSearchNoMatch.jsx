// @ts-check
"use client";

/**
 * Module:   OfferSearchNoMatch
 * Purpose:  A page's own search found nothing: say so, and offer the two ways
 *           on, the whole list (onShowAll drops the search and the filters) or the same words in the whole site. One
 *           look for events, experiences, group buys and surprise bags.
 */
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";

/** @param {{ query: string, kind: "events" | "experiences" | "groups" | "bags", onShowAll: () => void, testId: string }} props */
export default function OfferSearchNoMatch({ query, kind, onShowAll, testId }) {
  const t = useTranslations("search.offer_scope");
  return (
    <div className="grid justify-items-start gap-3 py-8" data-testid={testId}>
      <p className="text-sm text-fg-muted" role="status">{t("no_match", { query })}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="outlined" size="sm" onClick={onShowAll}>{t(`all_${kind}`)}</Button>
        <Link href={`/producers?q=${encodeURIComponent(query)}`} data-testid="offer-search-site-wide"
          className="inline-flex min-h-touch items-center text-sm text-primary underline underline-offset-4 focus-ring">
          {t("site_wide")}
        </Link>
      </div>
    </div>
  );
}
