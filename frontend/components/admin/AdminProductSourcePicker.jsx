// @ts-check
"use client";

/**
 * Module:   AdminProductSourcePicker
 * Purpose:  «מבית עסק אחר באתר» on one product row of the admin edit
 *           page: the admin picks the business on the site that makes the
 *           product (Pri Teva's eggs → Ilan Halulan), or removes the link.
 *           The product sheet then links to that business.
 * Touches:  GET /search (businesses by name), PUT
 *           /admin/producers/{id}/products/{product_id}/source, GET
 *           /admin/producers/{id}/product-source-suggestions (the «אולי
 *           מבית» chips: the product's text names a business on the site;
 *           one request per page, shared by every row through the API cache).
 * Does NOT: accept free text (a source is always a business on the site),
 *           decide who may be a source (services/product_source.py does:
 *           a live business other than this one), or render the public line
 *           (components/public/ProductSheet.jsx).
 * History:  MEH-3977 (creation, Sapir 03/12/2026; suggestions the same day).
 */

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { AdminProductSourceSchema, AdminProductSourceSuggestionsSchema, SiteSearchSchema } from "@/lib/api-responses-admin";
import { useUserApi } from "@/lib/use-api";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { uiNames } from "@/components/ui/UiNames";

const MIN_QUERY = 2;
const DEBOUNCE_MS = 300;
const MAX_HITS = 6;

/**
 * @typedef {{ name: string, slug: string } | null | undefined} Source
 * @param {{ producerId: string, productId: string, initialSource?: Source }} props
 */
export default function AdminProductSourcePicker({ producerId, productId, initialSource = null }) {
  const t = useTranslations("settings.products.source");
  const tError = useTranslations("error");
  const inputId = useId();
  const [source, setSource] = useState(/** @type {Source} */ (initialSource));
  const [query, setQuery] = useState("");
  const hits = useBusinessHits(query, producerId);
  const suggested = useSuggestions(producerId, productId);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  /** @param {string | null} id */
  const save = async (id) => {
    setSaving(true);
    setError("");
    try {
      const r = await api.put(`/admin/producers/${producerId}/products/${productId}/source`, {
        source_producer_id: id,
      });
      const parsed = AdminProductSourceSchema.safeParse(r.data);
      // A 200 that fails the schema still saved: show what was asked for
      // being cleared or not, rather than contradict the database.
      if (parsed.success) setSource(parsed.data.source_producer);
      else if (id === null) setSource(null);
      setQuery("");
    } catch (err) {
      setError(errorMessage(err, tError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full flex flex-col gap-1" data-testid="admin-product-source">
      {source ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-fg-muted">{t("label")}:</span>
          <span className="font-medium" data-testid="admin-product-source-name">{source.name}</span>
          <Button variant="secondary" size="sm" busy={saving} onClick={() => save(null)}>
            {t("clear")}
          </Button>
        </p>
      ) : (
        <>
          {suggested.length > 0 && (
            <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="admin-product-source-suggested">
              <span className="text-fg-muted">{t("suggested")}</span>
              {suggested.map((s) => (
                <Button key={s.source_id} variant="secondary" size="sm" busy={saving} onClick={() => save(s.source_id)}>
                  {s.source_name}
                </Button>
              ))}
            </p>
          )}
          <SourceSearch
            inputId={inputId}
            query={query}
            onQuery={setQuery}
            hits={hits}
            saving={saving}
            onPick={(id) => save(id)}
          />
        </>
      )}
      {error && (
        <InlineMessage tone="error" data-testid="admin-product-source-error">
          {uiNames(error)}
        </InlineMessage>
      )}
    </div>
  );
}

/**
 * The search field and its results: 0 hits after a real query says so, 1 or
 * many are one button each.
 * @param {{ inputId: string, query: string, onQuery: (q: string) => void,
 *   hits: Array<{ id: string, name: string, city?: string | null }> | null,
 *   saving: boolean, onPick: (id: string) => void }} props
 */
function SourceSearch({ inputId, query, onQuery, hits, saving, onPick }) {
  const t = useTranslations("settings.products.source");
  return (
    <div className="flex flex-col gap-1">
      <Input
        id={inputId}
        size="sm"
        label={t("label")}
        placeholder={t("placeholder")}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        data-testid="admin-product-source-input"
      />
      {hits && hits.length === 0 && (
        <p className="text-xs text-fg-muted" data-testid="admin-product-source-empty">{t("none")}</p>
      )}
      {hits && hits.length > 0 && (
        <ul className="flex flex-wrap gap-2" data-testid="admin-product-source-hits">
          {hits.map((h) => (
            <li key={h.id}>
              <Button variant="secondary" size="sm" busy={saving} onClick={() => onPick(h.id)}>
                {h.city ? `${h.name} · ${h.city}` : h.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Businesses matching the query, from the site search (live businesses only),
 * minus the business being edited. null = nothing searched yet.
 * @param {string} query
 * @param {string} excludeId
 */
function useBusinessHits(query, excludeId) {
  // The answer is kept with the query it answers, so a short or changed query
  // reads null without a setState inside the effect.
  const [answer, setAnswer] = useState(
    /** @type {{ q: string, hits: Array<{ id: string, name: string, city?: string | null }> } | null} */ (null),
  );
  const q = query.trim();
  useEffect(() => {
    if (q.length < MIN_QUERY) return undefined;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const r = await api.get("/search", { params: { q, limit: MAX_HITS, as_typed: true } });
        const parsed = SiteSearchSchema.safeParse(r.data);
        if (live) setAnswer({ q, hits: parsed.success ? parsed.data.producers.filter((p) => p.id !== excludeId) : [] });
      } catch {
        // A failed search is not «no business by that name»: show nothing.
        if (live) setAnswer(null);
      }
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, excludeId]);
  return q.length >= MIN_QUERY && answer?.q === q ? answer.hits : null;
}

/**
 * The «אולי מבית» suggestions for one product: 0 → nothing shown, 1 or
 * many → one button each. A failed or malformed read shows none.
 * @param {string} producerId
 * @param {string} productId
 * @returns {Array<{ source_id: string, source_name: string }>}
 */
function useSuggestions(producerId, productId) {
  const { data } = useUserApi(`/admin/producers/${producerId}/product-source-suggestions`);
  const parsed = AdminProductSourceSuggestionsSchema.safeParse(data);
  if (!parsed.success) return [];
  return parsed.data.filter((s) => s.product_id === productId);
}
