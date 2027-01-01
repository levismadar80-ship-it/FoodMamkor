// @ts-check
"use client";

/**
 * Module:   CatalogSync
 * Purpose:  «ייבוא מגיליון» on the products card (ADR-044 phase 2, MEH-4425).
 *           The owner connects a Google Sheet link or uploads a CSV from
 *           Excel; the server reads it and applies it to her products: a new
 *           product becomes a draft for our review, price and stock of an
 *           existing one update, a product gone from the list is marked out of
 *           stock. She sees what was read, the rows that were skipped and why,
 *           and can read the sheet again, upload a newer file or disconnect.
 *           Placement (rule 37b): a secondary action on the products list, as
 *           Shopify («Import» on Products), Wix Stores («More Actions → Import»)
 *           and Square (Item library → «Actions → Import») place it.
 * Touches:  GET/DELETE /producers/me/catalog-connections ·
 *           POST …/sheet (JSON) · POST …/csv (multipart) · POST …/{id}/run.
 * Does NOT: read or parse the sheet (backend/app/services/catalog_sources.py),
 *           decide what changes (services/catalog_ingest.py), or fetch the
 *           product list — the parent reloads it through `onSynced`.
 * Related:  components/MenuImport.jsx (the photo import beside it) ·
 *           backend/app/routers/catalog_connections.py · docs/features/catalog-sync.md.
 * History:  MEH-4425 (creation, 14/12/2026).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileArrowUp, Table } from "@phosphor-icons/react";
import api from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { parseNaiveUtc } from "@/lib/dates";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import Pressable from "@/components/ui/Pressable";
import {
  ListCatalogConnectionsProducersMeCatalogConnectionsGetResponse as ConnectionsOut,
  ConnectSheetProducersMeCatalogConnectionsSheetPostResponse as RunOut,
} from "@/lib/generated/api.zod";
import { uiNames } from "@/components/ui/UiNames";

const MAX_CSV_BYTES = 5 * 1024 * 1024; // catalog_sources.MAX_SOURCE_BYTES
const ROW_REASONS = new Set(["missing_name", "id_too_long", "unknown_stock", "duplicate", "too_many_rows", "unknown_price"]);

/** @typedef {{ id: string, kind: string, source_url: string, status: string, is_primary: boolean, last_run_at?: string | null, last_ok_at?: string | null }} Connection */
/** @typedef {{ outcome: string, items_seen: number, items_created: number, items_updated: number, items_skipped: number, row_errors: {row: number, reason: string}[], row_errors_truncated: boolean, connection: Connection }} Run */

/** A blank-but-headed CSV the owner can open in Excel (BOM so Excel reads the Hebrew). */
/** @param {string} csv the sample in the owner's language (headers the server reads, catalog_sources._HEADERS) */
function downloadTemplate(csv) {
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "products.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/** @param {unknown} data @returns {Connection[]} */
function toConnections(data) {
  const parsed = ConnectionsOut.safeParse(data);
  return parsed.success ? /** @type {Connection[]} */ (parsed.data) : [];
}

/**
 * Not connected, panel closed: the entry button, or only the last result when
 * the host's import list is folded (no empty gap when there is none).
 * @param {{ folded: boolean, hasResult: boolean, label: string, onOpen: () => void, children: import("react").ReactNode }} props
 */
function CatalogEntry({ folded, hasResult, label, onOpen, children }) {
  if (folded) return <div className={hasResult ? "mb-4" : undefined}>{children}</div>;
  return (
    <div data-testid="catalog-button" className="mb-4">
      <Button type="button" variant="outlined" size="sm" leadingIcon={<Table size={16} aria-hidden="true" />}
        className="w-full sm:w-auto" onClick={onOpen}>
        {label}
      </Button>
      {children}
    </div>
  );
}

/**
 * `hidden`: a product form is open; the entry button steps aside, a panel in
 * progress stays. `onSynced`: a run changed products — the parent reloads.
 * `folded`: the host's «ייבוא מוצרים» is closed (MEH-4821): only the entry
 * button steps aside; a connected sheet, a result and a load error stay.
 * `beforeWrite`: called when the panel opens and when a run starts (a delete that
 * waits for its undo goes first, MEH-4467).
 * @param {{ onSynced: () => void, hidden?: boolean, folded?: boolean, beforeWrite?: () => unknown }} props
 */
export default function CatalogSync({ onSynced, hidden = false, folded = false, beforeWrite = undefined }) {
  const t = useTranslations("settings.products.catalog_sync");
  const tp = useTranslations("settings.products");
  const tErr = useTranslations("error");
  const locale = useLocale();
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  const [connections, setConnections] = useState(/** @type {Connection[] | null} */ (null));
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(/** @type {"sheet" | "csv"} */ ("sheet"));
  const [url, setUrl] = useState("");
  const [file, setFile] = useState(/** @type {File | null} */ (null));
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [result, setResult] = useState(/** @type {Run | null} */ (null));
  // what to repeat when the owner confirms a shorter list
  const [retry, setRetry] = useState(/** @type {{ id: string, csv: File | null } | null} */ (null));
  const [loadFailed, setLoadFailed] = useState(false);
  const [confirmingId, setConfirmingId] = useState(/** @type {string | null} */ (null));

  const load = useCallback(async () => {
    try {
      setConnections(toConnections((await api.get("/producers/me/catalog-connections")).data));
      setLoadFailed(false);
    } catch {
      // Unknown, not «none»: offering to connect could add a second source.
      setLoadFailed(true);
    }
  }, []);

  // First read: state is set in the request's callback, not in the effect.
  useEffect(() => {
    let alive = true;
    api.get("/producers/me/catalog-connections")
      .then((res) => { if (alive) setConnections(toConnections(res.data)); })
      .catch(() => { if (alive) setLoadFailed(true); });
    return () => { alive = false; };
  }, []);

  /**
   * One read: show what changed, or offer to confirm a shorter list. A
   * confirmed sheet is read again with `confirm_shrink`; a CSV is sent again.
   * @param {Promise<any>} call @param {File | null} csv
   */
  const runAndShow = async (call, csv) => {
    setBusy(true);
    setError("");
    setRetry(null);
    try {
      const res = await call;
      const parsed = RunOut.safeParse(res.data);
      const run = parsed.success ? /** @type {Run} */ (parsed.data) : null;
      setResult(run);
      // The read reached the server either way: the panel's job is done.
      setOpen(false);
      setUrl("");
      setFile(null);
      setConsent(false);
      if (!run) {
        setError(t("read_unclear"));
        onSynced();
      } else if (run.outcome === "aborted") {
        const id = run.connection.id;
        setRetry({ id, csv });
      } else {
        onSynced();
      }
      await load();
    } catch (err) {
      setError(errorMessage(err, tErr));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const uploadCsv = (/** @type {File} */ f, /** @type {boolean} */ confirm) => {
    beforeWrite?.();
    const fd = new FormData();
    fd.append("file", f, f.name);
    fd.append("consent", "true");
    fd.append("confirm_shrink", confirm ? "true" : "false");
    return api.post("/producers/me/catalog-connections/csv", fd);
  };

  const runSheet = (/** @type {string} */ id, /** @type {boolean} */ confirm) => {
    beforeWrite?.();
    return api.post(`/producers/me/catalog-connections/${id}/run${confirm ? "?confirm_shrink=true" : ""}`);
  };

  const submit = async () => {
    setFieldError("");
    if (source === "sheet" && !url.trim()) { setFieldError("url_required"); document.getElementById("catalog-sheet-url")?.focus(); return; }
    if (source === "csv" && !file) { setFieldError("file_required"); return; }
    if (source === "csv" && file && file.size > MAX_CSV_BYTES) { setError(tErr("api.catalog_too_big")); return; }
    if (!consent) { setFieldError("consent_required"); return; }
    if (source === "sheet") await runAndShow(api.post("/producers/me/catalog-connections/sheet", { url: url.trim(), consent: true }), null);
    else if (file) await runAndShow(uploadCsv(file, false), file);
  };

  const pickNewCsv = (/** @type {File | null} */ f) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!f) return;
    if (!connections?.length) { setFile(f); setFieldError(""); return; }
    // «העלאת קובץ חדש» on a connected CSV: consent was given when it was connected.
    if (f.size > MAX_CSV_BYTES) { setError(tErr("api.catalog_too_big")); return; }
    runAndShow(uploadCsv(f, false), f);
  };

  const disconnect = async (/** @type {string} */ id) => {
    setBusy(true);
    setError("");
    try {
      await api.delete(`/producers/me/catalog-connections/${id}`);
      setConfirmingId(null);
      setResult(null);
      setRetry(null);
      await load();
    } catch (err) {
      setError(errorMessage(err, tErr));
    } finally {
      setBusy(false);
    }
  };

  const when = (/** @type {string | null | undefined} */ v) => formatDate(parseNaiveUtc(v ?? null), locale, "dateTime");
  const live = connections ?? [];

  const filePicker = (
    <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1}
      aria-hidden="true" data-testid="catalog-file-input" onChange={(e) => pickNewCsv(e.target.files?.[0] ?? null)} />
  );

  const resultBlock = (
    // Always mounted, so a screen reader hears each new result.
    <div role="status" aria-live="polite">{result && (
    <div data-testid="catalog-result" className="space-y-2">
      {result.outcome === "aborted" ? (
        <>
          <p className="text-sm text-text">{t("aborted")}</p>
          {retry && (
            <Button type="button" size="sm" variant="outlined" busy={busy}
              data-testid="catalog-confirm-shrink" onClick={() => runAndShow(retry.csv ? uploadCsv(retry.csv, true) : runSheet(retry.id, true), retry.csv)}>
              {t("aborted_confirm")}
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="text-sm font-semibold text-text">{t("result_title")}</p>
          <ul className="text-sm text-fg-muted space-y-0.5">
            <li>{t("result_seen", { count: result.items_seen })}</li>
            {result.items_created > 0 && <li>{t("result_created", { count: result.items_created })}</li>}
            {result.items_updated > 0 && <li>{t("result_updated", { count: result.items_updated })}</li>}
            {result.items_skipped > 0 && <li>{t("result_skipped", { count: result.items_skipped })}</li>}
          </ul>
        </>
      )}
      {(result.row_errors?.length ?? 0) > 0 && (
        <div data-testid="catalog-row-errors">
          <p className="text-sm text-text">{t("row_errors_title")}</p>
          <ul className="text-sm text-fg-muted space-y-0.5">
            {(result.row_errors ?? []).map((e) => (
              <li key={`${e.row}-${e.reason}`}>
                {uiNames(t("row_line", { row: e.row, reason: t(`reason.${ROW_REASONS.has(e.reason) ? e.reason : "other"}`) }))}
              </li>
            ))}
          </ul>
          {result.row_errors_truncated && <p className="text-sm text-fg-muted">{t("rows_more")}</p>}
        </div>
      )}
    </div>
    )}</div>
  );

  // ── connected: one row per live source ──────────────────────────────────
  if (live.length > 0) {
    // Steps aside while a product form is open, unless a read is on screen.
    if (hidden && !busy && result?.outcome !== "aborted") return null;
    return (
      <section data-testid="catalog-connected" className="border border-border rounded-lg p-4 mb-4 space-y-3">
        <p className="text-sm font-semibold text-text">{t("connected_title")}</p>
        {live.map((c) => (
          <div key={c.id} className="space-y-2" data-testid="catalog-connection">
            <p className="text-sm text-text [overflow-wrap:anywhere]">
              {c.kind === "sheet" ? t("source_sheet") : t("kind_csv", { name: c.source_url })}
            </p>
            <p className="text-xs text-fg-muted">
              {c.last_ok_at ? t("last_ok", { when: when(c.last_ok_at) }) : t("never_ok")}
            </p>
            {c.is_primary ? (
              <p className="text-xs text-fg-muted">{c.kind === "sheet" ? uiNames(t("hint_sheet")) : t("hint_csv")}</p>
            ) : (
              <InlineMessage tone="info" size="xs">{t("not_primary")}</InlineMessage>
            )}
            {c.status === "paused" && !(result?.outcome === "aborted" && result.connection.id === c.id) && (
              <InlineMessage tone="info" size="xs">{c.kind === "sheet" ? t("paused") : t("paused_csv")}</InlineMessage>
            )}
            {c.status === "error" && <InlineMessage size="xs">{t("failed_last")}</InlineMessage>}
            {confirmingId === c.id ? (
              <div className="space-y-2" data-testid="catalog-disconnect-confirm">
                <p className="text-sm text-text">{t("disconnect_question")}</p>
                <ActionRow>
                  <Button type="button" size="sm" variant="danger" busy={busy}
                    onClick={() => disconnect(c.id)}>{t("disconnect")}</Button>
                  <Button type="button" size="sm" variant="outlined" onClick={() => setConfirmingId(null)}>
                    {tp("cancel_edit_cta")}
                  </Button>
                </ActionRow>
              </div>
            ) : (
              <ActionRow className="[&>:only-child]:justify-self-start">
                {!c.is_primary ? null : c.kind === "sheet" ? (
                  <Button type="button" size="sm" variant="outlined" busy={busy} loadingText={t("reading")}
                    data-testid="catalog-run" onClick={() => runAndShow(runSheet(c.id, false), null)}>
                    {t("run")}
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="outlined" loading={busy} loadingText={t("reading")}
                    leadingIcon={<FileArrowUp size={16} aria-hidden="true" />}
                    data-testid="catalog-upload-new" onClick={() => fileRef.current?.click()}>
                    {t("upload_new")}
                  </Button>
                )}
                <Button type="button" size="sm" variant="ghost" busy={busy}
                  data-testid="catalog-disconnect" onClick={() => setConfirmingId(c.id)}>
                  {t("disconnect")}
                </Button>
              </ActionRow>
            )}
          </div>
        ))}
        {filePicker}
        {resultBlock}
        {error && <InlineMessage size="sm">{error}</InlineMessage>}
      </section>
    );
  }

  // ── not connected: the button, or the connect panel ─────────────────────
  if (loadFailed && connections === null) {
    return <ListLoadError inline message={t("load_error")} onRetry={load} testId="catalog-load-error" className="mb-4" />;
  }
  if (!open) {
    if (hidden || connections === null) return null;
    return (
      <CatalogEntry folded={folded} hasResult={result !== null} label={t("button")}
        onOpen={() => { beforeWrite?.(); setOpen(true); setError(""); setResult(null); }}>
        {resultBlock}
      </CatalogEntry>
    );
  }

  return (
    <section data-testid="catalog-panel" className="border border-primary/30 rounded-lg p-4 mb-4 space-y-3">
      <p className="text-sm font-semibold text-text">{t("title")}</p>
      <p className="text-sm text-fg-muted">{t("intro")}</p>
      <p className="text-sm text-fg-muted">{uiNames(t("how"))}</p>
      <p className="text-sm text-fg-muted">{uiNames(t("columns"))}</p>
      <Pressable type="button" tapArea onClick={() => downloadTemplate(t("template_csv"))} data-testid="catalog-template"
        className="text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
        {t("template")}
      </Pressable>

      <fieldset className="space-y-1">
        <legend className="text-sm text-text mb-1">{t("source_label")}</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox radio name="catalog-source" checked={source === "sheet"} onChange={() => { setSource("sheet"); setFieldError(""); }}>
          {t("source_sheet")}
        </Checkbox>
        <Checkbox radio name="catalog-source" checked={source === "csv"} onChange={() => { setSource("csv"); setFieldError(""); }}>
          {t("source_csv")}
        </Checkbox>
        </div>
      </fieldset>

      {source === "sheet" ? (
        <Input id="catalog-sheet-url" type="url" dir="ltr" inputMode="url" label={t("url_label")}
          helperText={t("url_help")} placeholder="https://docs.google.com/spreadsheets/d/…"
          value={url} onChange={(e) => setUrl(e.target.value)}
          error={fieldError === "url_required" ? t("url_required") : undefined} />
      ) : (
        <div className="space-y-1">
          <Button type="button" size="sm" variant="outlined" leadingIcon={<FileArrowUp size={16} aria-hidden="true" />}
            data-testid="catalog-pick-file" onClick={() => fileRef.current?.click()}>
            {t("file_button")}
          </Button>
          {file && <p className="text-sm text-text [overflow-wrap:anywhere]" data-testid="catalog-file-name">{t("file_chosen", { name: file.name })}</p>}
          <p className="text-xs text-fg-muted">{uiNames(t("file_help"))}</p>
          {fieldError === "file_required" && <InlineMessage size="xs">{t("file_required")}</InlineMessage>}
        </div>
      )}
      {filePicker}

      <Checkbox checked={consent} onChange={(e) => { setConsent(e.target.checked); setFieldError(""); }}
        aria-invalid={fieldError === "consent_required" || undefined}
        aria-describedby={fieldError === "consent_required" ? "catalog-consent-error" : undefined}
        data-testid="catalog-consent">
        {t("consent")}
      </Checkbox>
      {fieldError === "consent_required" && <InlineMessage size="xs" id="catalog-consent-error">{t("consent_required")}</InlineMessage>}

      {resultBlock}
      {error && <InlineMessage size="sm">{error}</InlineMessage>}
      <ActionRow>
        <Button type="button" onClick={submit} busy={busy} loadingText={t("reading")} data-testid="catalog-submit">
          {source === "sheet" ? t("submit_sheet") : t("submit_csv")}
        </Button>
        <Button type="button" variant="outlined" busy={busy}
          onClick={() => { setOpen(false); setError(""); setFieldError(""); setResult(null); setRetry(null); }}>
          {tp("cancel_edit_cta")}
        </Button>
      </ActionRow>
    </section>
  );
}
