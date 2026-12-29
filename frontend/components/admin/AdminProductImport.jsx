// @ts-check
"use client";

/**
 * Module:   AdminProductImport
 * Purpose:  The admin imports a business's catalog from its existing store as
 *           DRAFTS, reviews them, and approves (in the owner's place, Sapir
 *           16.11) or deletes them. Nothing is public until approved.
 * Touches:  POST /admin/producers/{id}/product-import,
 *           GET /admin/producers/{id}/product-drafts,
 *           POST /admin/producers/{id}/product-drafts/approve,
 *           DELETE /admin/producers/{id}/product-drafts/{product_id}.
 * Does NOT: Fetch the source store (the rows are pasted as JSON — the
 *           extractor is scripts/import/mypips-extract.mjs), show or upload
 *           images (MEH-1184), or edit published products.
 *           GET /admin/producers/{id}/product-groups (MEH-3472: a draft's group).
 * History:  MEH-2312 (creation); MEH-3472 (each draft shows its group; the
 *           page is told the draft list so the organizer can order drafts).
 *           MEH-3872: the empty line's place is held while the drafts load.
 */

import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { PRICE_UNITS } from "@/lib/product-price";
import api from "@/lib/api";
import { useAskFirst } from "@/lib/use-ask-first";
import { detailToMessage } from "@/lib/errors";
import ListLoadError from "@/components/ui/ListLoadError";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import InlineMessage from "@/components/ui/InlineMessage";
import RowList from "@/components/ui/RowList";
// Rule 19: parse both responses before reading them (generated from openapi).
import {
  AdminImportProductsAdminProducersProducerIdProductImportPostResponse as ImportResultSchema,
  AdminListProductDraftsAdminProducersProducerIdProductDraftsGetResponse as DraftListSchema,
} from "@/lib/generated/api.zod";

const UNIT_KEYS = new Set(PRICE_UNITS);  // MEH-2936: one list

/**
 * @param {string} text
 * @returns {{ rows: any[] } | { error: string }}
 */
function parseRows(text) {
  try {
    const data = JSON.parse(text);
    const rows = Array.isArray(data) ? data : data?.rows;
    if (!Array.isArray(rows)) return { error: "shape" };
    return { rows };
  } catch {
    return { error: "json" };
  }
}

/** @param {{ producerId: string, onApproved?: () => void, onDraftsChange?: (drafts: any[]) => void, groupsVersion?: number }} props */
export default function AdminProductImport({ producerId, onApproved, onDraftsChange, groupsVersion = 0 }) {
  const t = useTranslations("admin.producers.product_import");
  const tUnit = useTranslations("price_unit");  // MEH-2936
  const tAsk = useTranslations("ask_first");
  const tPrice = useTranslations("product_price");
  const { ask, question } = useAskFirst();
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState(/** @type {any[] | null} */ (null));
  const [result, setResult] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  // MEH-3472: group id → name, for the «קבוצה: …» line under each draft.
  const [groupNames, setGroupNames] = useState(/** @type {Record<string, string>} */ ({}));
  const onDraftsChangeRef = useRef(onDraftsChange);
  useEffect(() => {
    onDraftsChangeRef.current = onDraftsChange;
  }, [onDraftsChange]);

  // Every draft-list change goes to the page too (null = not loaded).
  useEffect(() => {
    if (drafts) onDraftsChangeRef.current?.(drafts);
  }, [drafts]);

  const loadGroups = useCallback(() => {
    api
      .get(`/admin/producers/${producerId}/product-groups`)
      .then((r) => {
        const list = Array.isArray(r.data) ? r.data : [];
        setGroupNames(Object.fromEntries(list.map((/** @type {any} */ g) => [g.id, g.name])));
      })
      .catch(() => setGroupNames({}));  // the group line is a hint; the list still works
  }, [producerId]);

  // The organizer saved a group list (rename, delete): re-read the names so
  // the «קבוצה: …» lines don't show a group that is gone (MEH-3472 review).
  useEffect(() => {
    if (groupsVersion > 0) loadGroups();
  }, [groupsVersion, loadGroups]);

  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await api.get(`/admin/producers/${producerId}/product-drafts`);
      const parsed = DraftListSchema.safeParse(r.data);
      if (!parsed.success) throw new Error("schema");
      setDrafts(parsed.data);
      setLoadFailed(false);
      loadGroups();
    } catch {
      // A failed load is NOT "nothing to approve" — say so instead.
      setDrafts(null);
      setLoadFailed(true);
    }
  }, [producerId, loadGroups]);

  // First load: the fetch lives in the effect and sets state only from its
  // callbacks (react-hooks/set-state-in-effect); `load` is for reloads after
  // an import / approve / delete.
  useEffect(() => {
    let alive = true;
    api
      .get(`/admin/producers/${producerId}/product-drafts`)
      .then((r) => {
        const parsed = DraftListSchema.safeParse(r.data);
        if (!alive) return;
        setDrafts(parsed.success ? parsed.data : null);
        setLoadFailed(!parsed.success);
      })
      .catch(() => {
        if (!alive) return;
        setDrafts(null);
        setLoadFailed(true);
      });
    loadGroups();
    return () => {
      alive = false;
    };
  }, [producerId, loadGroups]);

  const run = async (/** @type {() => Promise<void>} */ fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(detailToMessage(err?.response?.data?.detail) || t("error"));
    } finally {
      setBusy(false);
    }
  };

  const onImport = () => {
    const parsed = parseRows(text);
    if ("error" in parsed) {
      setError(t(parsed.error === "json" ? "error_json" : "error_shape"));
      return;
    }
    run(async () => {
      const r = await api.post(`/admin/producers/${producerId}/product-import`, { rows: parsed.rows });
      const checked = ImportResultSchema.safeParse(r.data);
      if (!checked.success) throw new Error("schema");
      setResult(checked.data);
      setText("");
      await load();
    });
  };

  const onApproveAll = () =>
    run(async () => {
      // Exactly the drafts on screen — a second import that landed after this
      // list loaded is never published unseen.
      const r = await api.post(`/admin/producers/${producerId}/product-drafts/approve`, {
        product_ids: (drafts || []).map((d) => d.id),
      });
      setResult({ approved: r.data.approved });
      await load();
      // MEH-3456: the page's product list (and its photo panel) now has new
      // rows — let it re-read them.
      onApproved?.();
    });

  const onDelete = (/** @type {string} */ id) =>
    run(async () => {
      await api.delete(`/admin/producers/${producerId}/product-drafts/${id}`);
      await load();
    });

  const count = drafts?.length ?? 0;

  return (
    <Card as="section" padding="wide" className="space-y-4" data-testid="admin-product-import">
      {question}
      <Heading level={2} size={3} tone="primary">{t("title")}</Heading>
      <p className="text-sm text-fg-muted">{t("intro")}</p>

      <Textarea
        label={t("paste_label")}
        helperText={t("paste_help")}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        dir="ltr"
        className="font-mono text-xs resize-y"
      />
      <Button type="button" size="sm" onClick={onImport} busy={busy} disabled={!text.trim()}>
        {t("import_cta")}
      </Button>

      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {result && "created" in result && (
        <InlineMessage tone="success" data-testid="import-result">
          {t("result", {
            created: result.created,
            skipped: result.skipped_duplicates.length,
            invalid: result.invalid.length,
          })}
        </InlineMessage>
      )}
      {result?.invalid?.length > 0 && (
        <ul className="text-xs text-fg-muted list-disc ps-5" data-testid="import-invalid">
          {result.invalid.map((/** @type {any} */ row) => (
            <li key={row.index}>
              {t("invalid_row", { n: row.index + 1, name: row.name || "—", reason: row.reason })}
            </li>
          ))}
        </ul>
      )}
      {result?.unknown_units?.length > 0 && (
        <InlineMessage tone="error" data-testid="import-unknown-units">
          {t("unknown_units", { units: result.unknown_units.join(", ") })}
        </InlineMessage>
      )}
      {result && "approved" in result && (
        <InlineMessage tone="success">{t("approved", { count: result.approved })}</InlineMessage>
      )}

      <div className="flex items-center justify-between gap-3">
        <h3 className="font-medium">{t("drafts_title", { count })}</h3>
        {count > 0 && (
          <Button type="button" size="sm" variant="outlined" onClick={onApproveAll} busy={busy}>
            {t("approve_all_cta", { count })}
          </Button>
        )}
      </div>
      {loadFailed && <ListLoadError inline message={t("load_failed")} onRetry={load} testId="product-drafts-load-error" />}
      {drafts !== null && count === 0 && <p className="text-sm text-fg-muted" data-testid="drafts-empty">{t("drafts_empty")}</p>}
      {/* MEH-3872: until the drafts answer, the empty line's place is held
          unseen, so its arrival does not push the form below it down (the
          load guard measured 36 px, ~1 s after load). */}
      {drafts === null && !loadFailed && (
        <p className="text-sm text-fg-muted invisible" aria-hidden="true" data-testid="draft-list-pending">
          {t("drafts_empty")}
        </p>
      )}
      {count > 0 && (
        <RowList className="text-sm" data-testid="draft-list">
          {drafts?.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2">
              <span className="flex-1 min-w-0">
                <span className="block truncate own-direction">{d.name}</span>
                {d.group_id && groupNames[d.group_id] && (
                  <span className="block truncate text-xs text-fg-muted" data-testid="draft-group">
                    {t("draft_group", { name: groupNames[d.group_id] })}
                  </span>
                )}
              </span>
              <span className="text-fg-muted shrink-0">
                {/* MEH-4467: a draft with no price is not shown as a zero price. */}
                {d.price_min == null ? tPrice("varies") : (
                  <>
                    <span className="numeric">
                      {Number(d.price_min)}
                      {"\u00A0"}
                      {MARKET.currencySymbol}
                    </span>{" "}
                    {tUnit(UNIT_KEYS.has(d.price_unit) ? d.price_unit : "unit")}
                  </>
                )}
              </span>
              <Button type="button" size="sm" variant="text" onClick={() => ask({ title: tAsk("draft.title", { name: d.name }), body: tAsk("draft.body"), confirm: tAsk("draft.confirm"), run: () => onDelete(d.id) })} busy={busy}>
                {t("delete_cta")}
              </Button>
            </li>
          ))}
        </RowList>
      )}
    </Card>
  );
}
