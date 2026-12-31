// @ts-check
/**
 * Module: ProducersFilterEmptyState
 * Purpose: Render the escape paths for a search or filter with no producers.
 * Related: ProducersClient owns filter selection and result fetching.
 */
import { ArrowLeft, MagnifyingGlass, Plant, Sparkle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { categoryLabel } from "@/lib/category-label";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { openSiteChat } from "@/lib/business-chat";
import { popularSearchCategories } from "@/lib/home-categories";
import { useChipCopy } from "@/lib/use-chip-copy";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import Pressable from "@/components/ui/Pressable";

/**
 * @param {{ onClear: () => void, onPickCategory?: (id: string | number) => void,
 *   searchQ?: string, orderDate?: string, filters?: Array<{key: string, label: string}>, onRemoveFilter?: (key: string) => void,
 *   categories?: Array<{id: string | number, name?: string|null, slug?: string|null}> }} props
 */
export function FilterEmptyState({ onClear, onPickCategory, searchQ, categories = [], orderDate = "", filters = [], onRemoveFilter }) {
  const t = useTranslations("producers");
  const withChipCopy = useChipCopy();
  // MEH-2827 PR 4: a search that found nothing is the moment someone knows a
  // business we don't — the footer link was the only way to /recommend.
  const tRoot = useTranslations(); // nav.footer.recommend + category_names (MEH-3076)
  // MEH-2634: ALL live categories, deliberately NOT the `visibleCategories` /
  // `categoryChips` subset the filter row uses. That subset is data-gated on
  // what the CURRENT result set loaded (`loadedCategoryIds`), and this state
  // renders precisely when the result set is EMPTY — so the gated list is
  // empty too and the escape hatch would offer nothing at all. Measured: 0
  // chips rendered before this was changed. The gate is right for a chip row
  // that filters the results in place; it is wrong for a way out of them.
  // Sapir 22/12: the site's main categories only, as in the home search. All
  // of them were five rows of chips, under the chat button on a phone.
  const escapeChips = searchQ ? popularSearchCategories(categories) : [];
  return (
    <div className="text-center pt-6 pb-16" data-testid="producers-filter-empty">
      <div
        className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-50 mb-4"
        aria-hidden="true"
      >
        {searchQ
          ? <MagnifyingGlass size={24} weight="bold" className="text-primary" aria-hidden="true" />
          : <Plant size={24} weight="fill" className="text-primary" aria-hidden="true" />}
      </div>
      {/* MEH-3080: announced when the results empty out, and a long typed
          query wraps instead of widening the phone screen. */}
      <div role="status" aria-atomic="true">
        <SectionHeading size="content" className="mb-2 [overflow-wrap:anywhere]">
          {searchQ
            ? t("empty.no_match_search", { q: searchQ })
            : orderDate ? t("empty.no_open_on_date") : t("empty.no_match_filters")}
        </SectionHeading>
        {/* The date's heading already says what to try. */}
        {(searchQ || !orderDate) && <p className="text-fg-muted text-sm mb-6">
          {searchQ ? t("empty.search_hint") : t("empty.filters_hint")}
        </p>}
      </div>
      {/* Sapir 22/12: «remove one of the filters» names each one and removes
          it here. The chosen category could be scrolled out of its row, so an
          empty list never said what emptied it (Baymard, applied filters). */}
      {filters.length > 0 && (
        <div className="flex flex-wrap justify-center gap-x-2 mb-4" data-testid="producers-empty-filters">
          {filters.map(withChipCopy).map(({ key, label }) => (
            <AppliedFilterPill key={key} label={label} onRemove={() => onRemoveFilter?.(key)} testId={`producers-empty-filter-${key}`} />
          ))}
        </div>
      )}
      {onPickCategory && escapeChips.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2 mb-6">
          {escapeChips.map((c) => (
            <Pressable
              key={c.id}
              type="button"
              onClick={() => onPickCategory(c.id)}
              data-testid="producers-empty-category"
              className="bg-surface border border-border text-text rounded-full inline-flex items-center min-h-11 px-4 py-1.5 text-sm hover:border-primary hover:text-primary transition"
            >
              {categoryLabel(tRoot, c)}
            </Pressable>
          ))}
        </div>
      )}
      {/* Sapir 30/12, by what helps her most. The filled one always leads to
          businesses (it clears the search and the filters). The assistant is
          outlined: it may help, and its own button is on every page. Without a
          search it is the one button. It says what she gets, not what is erased
          (Sapir 30/12, on every empty screen). */}
      <ActionRow className={`mx-auto max-w-sm sm:max-w-none ${searchQ ? "" : "justify-items-center"}`}>
        <Button type="button" onClick={onClear} data-testid="producers-empty-clear" size="lg" variant="primary">
          {t("title.all")}
        </Button>
        {searchQ && (
          <Button type="button" variant="outlined" size="lg" aria-haspopup="dialog"
            onClick={() => openSiteChat("no_results", searchQ)} data-testid="search-ask-assistant"
            leadingIcon={<Sparkle size={20} aria-hidden="true" />}>
            {tRoot("chat.launcher_open_label")}
          </Button>
        )}
      </ActionRow>
      {searchQ && (
        <div className="mt-4">
          <Link
            href={`/recommend?name=${encodeURIComponent(searchQ)}`}
            data-testid="recommend-link-search"
            className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {tRoot("nav.footer.recommend")}
            <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
          </Link>
        </div>
      )}
    </div>
  );
}
