// @ts-check
"use client";
/**
 * Module:   ProductPriceFilter
 * Purpose:  A shop's products by price: what the visitor picked
 *           (useProductPriceFilter), the panel the header's «סינון» opens
 *           (ProductPriceSheet, the same panel as on every list page), the
 *           empty list, and the order-by-price choice the search panel shows
 *           (ProductSortChoice).
 * Does NOT: compute prices or sort (lib/product-price-order.js), or draw a
 *           button: a page registers its panel with the header (docs/DESIGN.md,
 *           «City, search and «סינון» are one box»).
 * Related:  app/[locale]/producer/[id]/components/ProducerSections.jsx,
 *           components/ProducersClient.jsx (the search)
 * History:  MEH-4467 (creation, Sapir 30/12/2026: one place for the filter)
 */
import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import FilterSheetSection from "@/components/FilterSheetSection";
import Button from "@/components/ui/Button";
import PillChoice from "@/components/ui/PillChoice";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { trackEvent } from "@/lib/analytics";
import { formatPrice } from "@/lib/utils";
import { PRICE_SORTS, offersPriceFilter, priceCeilings } from "@/lib/product-price-order";

const FilterSheet = dynamic(windowChunk(() => import("@/components/FilterSheet"), "FilterSheet"), { ssr: false, loading: WindowLoading });

const WEIGHED = new Set(["kg", "100g"]);

/** @typedef {import("@/lib/product-price-order").ProductSort} ProductSort */
/** @type {{ sort: ProductSort, upTo: number | null }} */
const NOTHING_PICKED = { sort: "default", upTo: null };

/**
 * @param {any[]} products every product of the shop, the leading one too
 * @param {Date} now
 * @param {() => void} onArranged after the panel closed on another choice
 */
export function useProductPriceFilter(products, now, onArranged) {
  const [choice, setChoice] = useState(NOTHING_PICKED);
  const [open, setOpen] = useState(false);
  const atOpen = useRef(choice);
  const offered = offersPriceFilter(products, now);
  const shown = offered ? choice : NOTHING_PICKED;
  const clear = useCallback(() => setChoice(NOTHING_PICKED), []);
  return {
    offered,
    choice: shown,
    on: shown.sort !== "default" || shown.upTo !== null,
    open: open && offered,
    clear,
    pick: (/** @type {Partial<typeof NOTHING_PICKED>} */ part) => {
      trackEvent("product_price_filter", { from: "shop", ...part });
      setChoice({ ...choice, ...part });
    },
    show: () => {
      atOpen.current = choice;
      setOpen(true);
    },
    close: () => {
      setOpen(false);
      if (atOpen.current !== choice) onArranged();
    },
  };
}

/** What the pills are called: in a shop, and beside the businesses of a search. */
const SORT_WORDS = /** @type {const} */ ({
  shop: { title: "sort", own: "shop_order" },
  search: { title: "search_sort", own: "best_match" },
});

/**
 * «מיון» as pills; the first is the order before any choice.
 * @param {{ from: keyof typeof SORT_WORDS, value: ProductSort, onChange: (next: ProductSort) => void }} props
 */
export function ProductSortChoice({ from, value, onChange }) {
  const t = useTranslations("product_price_filter");
  const tSort = useTranslations("producers.sort"); // the words of every «מיון»
  const words = SORT_WORDS[from];
  const title = t(words.title);
  return (
    <FilterSheetSection title={title}>
      <PillChoice hideLabel label={title} value={value} testId="product-sort"
        options={[{ value: "default", label: t(words.own) }, ...PRICE_SORTS.map((sort) => ({ value: sort, label: tSort(sort) }))]}
        onChange={(next) => onChange(/** @type {ProductSort} */ (next))} />
    </FilterSheetSection>
  );
}

/** @param {{ filter: ReturnType<typeof useProductPriceFilter>, products: any[], now: Date, resultCount: number }} props */
export function ProductPriceSheet({ filter, products, now, resultCount }) {
  const t = useTranslations("product_price_filter");
  const chip = useTranslations("filter_axes.price_30");
  if (!filter.open) return null;
  const { sort, upTo } = filter.choice;
  const ceilings = priceCeilings(products, now);
  return (
    <FilterSheet open onClose={filter.close} onClearAll={filter.clear} title={t("title")}
      resultCount={resultCount} resultKind="products"
      chips={[]} data-chip-gate="none: sort and price only" chipState={{}} onToggleChip={() => {}}
      beforeGroups={<>
        <ProductSortChoice from="shop" value={sort}
          onChange={(next) => filter.pick({ sort: next })} />
        {ceilings.length > 0 && (
          <FilterSheetSection title={t("price")}>
            <PillChoice hideLabel label={t("price")} value={String(upTo ?? "all")} testId="product-price"
              options={[{ value: "all", label: t("any_price") },
                ...ceilings.map((n) => ({ value: String(n), label: t("up_to", { price: formatPrice(n) ?? "" }) }))]}
              onChange={(next) => filter.pick({ upTo: next === "all" ? null : Number(next) })} />
            {products.some((p) => WEIGHED.has(p.price_unit)) && <p className="m-0 text-xs text-fg-muted" data-testid="product-price-unit-note">{chip("subtext")}</p>}
          </FilterSheetSection>
        )}
      </>} />
  );
}

/** A group with nothing under the price. @param {{ upTo: number, onClear: () => void }} props */
export function ProductPriceEmpty({ upTo, onClear }) {
  const t = useTranslations("product_price_filter");
  const sheet = useTranslations("filters.sheet");
  return (
    <div className="py-6 text-center border-t border-border" role="status" data-testid="product-price-empty">
      <p className="text-sm text-fg-muted mb-2">{t("empty", { price: formatPrice(upTo) ?? "" })}</p>
      <Button size="sm" variant="outlined" onClick={onClear}>{sheet("clear")}</Button>
    </div>
  );
}
