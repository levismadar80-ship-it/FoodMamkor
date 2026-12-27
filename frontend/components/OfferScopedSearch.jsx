// @ts-check
"use client";

/**
 * Purpose: The search form that searches only the current offers list, with a way out to the whole site.
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import FieldAction from "@/components/ui/FieldAction";
import Button from "@/components/ui/Button";

export default function OfferScopedSearch({ initialQuery, label, placeholder, onCommit, searchSite }) {
  const t = useTranslations("search.offer_scope");
  const [query, setQuery] = useState(initialQuery);
  const id = useId();
  return (
    <form role="search" data-testid="offer-scoped-search" aria-label={label} className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      onCommit(query.trim());
    }}>
      <FieldAction id={id} label={label} action={t("submit")} value={query} onChange={(event) => setQuery(event.target.value)} clear={{ label: t("clear"), onClear: () => setQuery("") }} data-autofocus
        type="search" enterKeyHint="search" maxLength={120} /* under the server search cap (q max_length=200, routers/search.py) */ placeholder={placeholder}
        aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className="text-xs text-fg-muted">{t("scope_hint")}</p>
      <Button variant="text" className="-ms-5 underline underline-offset-4" onClick={() => searchSite(query.trim())}>{t("site_wide")}</Button>
    </form>
  );
}
