"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

export default function OfferScopedSearch({ initialQuery, label, placeholder, onCommit, searchSite }) {
  const t = useTranslations("search.offer_scope");
  const [query, setQuery] = useState(initialQuery);
  const id = useId();
  return (
    <form role="search" data-testid="offer-scoped-search" aria-label={label} className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      onCommit(query.trim());
    }}>
      <label htmlFor={id} className="block text-sm font-semibold text-text">{label}</label>
      <input id={id} value={query} onChange={(event) => setQuery(event.target.value)} data-autofocus
        type="search" enterKeyHint="search" maxLength={120} placeholder={placeholder}
        className="w-full min-h-11 rounded-xl border border-border bg-surface-card px-3 text-base focus-ring" />
      <p className="text-sm text-fg-muted">{t("scope_hint")}</p>
      <div className="flex flex-wrap gap-x-3">
        <button type="submit" className="min-h-11 rounded-full bg-primary px-4 font-semibold text-white focus-ring">{t("submit")}</button>
        <button type="button" className="min-h-11 text-sm text-primary underline underline-offset-4 focus-ring" onClick={() => searchSite(query.trim())}>{t("site_wide")}</button>
      </div>
    </form>
  );
}
