// @ts-check
"use client";
/**
 * Module:   ProductSearch
 * Purpose:  The business page's product search (MEH-4572): one field above a
 *           long list, and the line that says nothing matched, with a way out.
 *           Wolt and 10bis put the same field at the top of a long menu.
 * Does NOT: decide when it shows or filter (ProducerSections.jsx with
 *           lib/product-menu-filter.js).
 * History:  MEH-4572 (creation)
 */
import { useTranslations } from "next-intl";

import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";

/** @param {{ query: string, onChange: (next: string) => void }} props */
export function ProductSearchField({ query, onChange }) {
  const t = useTranslations("producer.detail.sections.products");
  return (
    <div className="mb-3">
      <Input
        type="search"
        size="sm"
        label={t("search_label")}
        placeholder={t("search_placeholder")}
        value={query}
        maxLength={60} /* MEH-4443: filters the products already on the page; no request carries it, so there is no server limit to read */
        inputMode="search"
        autoComplete="off"
        onChange={(/** @type {any} */ e) => onChange(e.target.value)}
        data-testid="product-search"
      />
    </div>
  );
}

/** @param {{ query: string, onClear: () => void }} props */
export function ProductSearchEmpty({ query, onClear }) {
  const t = useTranslations("producer.detail.sections.products");
  return (
    <div className="py-6 text-center border-t border-border" role="status" data-testid="product-search-empty">
      {/* The visitor's own words, up to 60 characters and maybe with no
          space: they break only where they cannot fit, so the line stays on
          the screen at 390 (MEH-3200 placement audit). */}
      <p className="text-sm text-fg-muted mb-2 [overflow-wrap:anywhere]" data-testid="product-search-empty-text">{t("search_empty", { query: query.trim() })}</p>
      <Button size="sm" variant="outlined" onClick={onClear}>
        {t("search_clear")}
      </Button>
    </div>
  );
}
