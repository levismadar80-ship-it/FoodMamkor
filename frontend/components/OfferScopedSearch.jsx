// @ts-check
"use client";

/**
 * Purpose: The search form that searches only the current offers list, with a way out to the whole site.
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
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
      <Input id={id} label={label} value={query} onChange={(event) => setQuery(event.target.value)} data-autofocus
        type="search" enterKeyHint="search" maxLength={120} /* under the server search cap (q max_length=200, routers/search.py) */ placeholder={placeholder}
        helperText={t("scope_hint")} />
      <div className="flex flex-wrap gap-x-3">
        <Button type="submit">{t("submit")}</Button>
        <Button variant="text" className="underline underline-offset-4" onClick={() => searchSite(query.trim())}>{t("site_wide")}</Button>
      </div>
    </form>
  );
}
