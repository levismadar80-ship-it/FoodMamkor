// @ts-check
"use client";

/**
 * Module:   ImportOpener
 * Purpose:  The first screen of business signup (MEH-297 + MEH-3457):
 *           «כבר יש לכם אתר או תפריט?» with four ways in: a link to the
 *           business's own website, a photo or PDF of its menu, screenshots
 *           of its own Wolt store (MEH-4590, Sapir 22/12), or the one
 *           «נכין לכם טיוטה» request (/recommend?mine=1, Sapir 13/12: one
 *           place and one wording for that help). «הרשמה רגילה» skips it.
 *           Nothing is read until the ownership box is ticked; after a read
 *           the owner sees her page as a preview (ImportPreview), not a form.
 * Touches:  POST /register/producer/import/scan · POST /register/producer/import/read.
 * Does NOT: save anything on the server, fill the form (RegisterProducerClient
 *           does, through `onApply`), or keep the product rows
 *           (lib/signup-import.js does, for the dashboard review).
 * Related:  backend/app/routers/signup_import.py · ./ImportPreview.jsx ·
 *           components/MenuImport.jsx (the same file shrinking and errors).
 * History:  MEH-297 + MEH-3457 (creation, 21/12/2026; QuickFood's signup
 *           opener, /mnt/project-files/quickfood-research-2026-12-21/);
 *           MEH-4590 (the Wolt way, 22/12/2026: up to 20 screenshots, read 5
 *           at a time by lib/menu-batches.js, never a Wolt link).
 */

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileArrowUp, Globe, HandHeart, Storefront } from "@phosphor-icons/react";
import api from "@/lib/api";
import { Link } from "@/i18n/navigation";
import { shrinkMenuImage } from "@/lib/menu-image";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import { detailToMessage } from "@/lib/errors";
import { scanFoundSomething } from "@/lib/signup-import";
import { ACCEPT_SCREENSHOTS, readMenuInBatches } from "@/lib/menu-batches";
import {
  ScanForSignupRegisterProducerImportScanPostResponse as ScanOut,
  ReadForSignupRegisterProducerImportReadPostResponse as ReadOut,
} from "@/lib/generated/api.zod";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import PageTitle from "@/components/ui/PageTitle";
import ImportPreview from "./ImportPreview";

const MAX_MENU_FILES = 5;
const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf";
const DRAFT_HREF = "/recommend?mine=1";

/** @param {any} err @param {string} fallback */
function importErrorText(err, fallback) {
  const status = err?.response?.status;
  if ([413, 415, 422, 429, 503].includes(status)) {
    return detailToMessage(err.response.data?.detail) || fallback;
  }
  return fallback;
}

/** @param {File[]} files @param {"wolt" | null} [source] */
async function menuForm(files, source = null) {
  const fd = new FormData();
  let total = 0;
  // MEH-4590: the reader is told the files are Wolt screenshots.
  if (source) fd.append("source", source);
  for (const f of files.slice(0, MAX_MENU_FILES)) {
    const blob = await shrinkMenuImage(f);
    total += blob.size;
    fd.append("files", blob, f.name);
  }
  fd.append("owner_confirmed", "true");
  return total > MAX_UPLOAD_BYTES ? null : fd;
}

/**
 * One of the three ways in: a big tappable row with an icon, a title and a line.
 * @param {{ icon: import("react").ReactNode, title: string, body?: string, testId: string, onClick?: () => void, href?: string }} props
 */
function Way({ icon, title, body, testId, onClick, href }) {
  const inner = (
    <span className="flex items-center gap-3 text-start">
      <span className="shrink-0 w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center" aria-hidden="true">{icon}</span>
      <span className="flex flex-col">
        <span className="font-semibold text-text">{title}</span>
        {body && <span className="text-sm text-fg-muted">{body}</span>}
      </span>
    </span>
  );
  const look = "block w-full rounded-md border border-primary/30 bg-surface px-4 py-3 hover:border-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  if (href) return <Link href={href} data-testid={testId} className={look}>{inner}</Link>;
  return <Pressable data-testid={testId} onClick={onClick} className={look}>{inner}</Pressable>;
}

/**
 * @param {{
 *   onApply: (result: { scan: Record<string, any> | null, rows: any[], consentedAt: string, source: "wolt" | null, readInfo?: { merged: number, failed: boolean, capped: boolean } | null }) => void,
 *   onSkip: () => void,
 * }} props
 */
export default function ImportOpener({ onApply, onSkip }) {
  const t = useTranslations("auth.register.producer.import");
  // The same words the server answers with when the box was not ticked.
  const tApi = useTranslations("error.api");
  // MEH-297: the one wording for the draft request (join.draft.title, a core subtree).
  const tRoot = useTranslations();
  // MEH-4590: the screenshot steps, shared with the dashboard (MenuImportScreenshots.jsx).
  const ts = useTranslations("screenshot_import");
  const [mode, setMode] = useState(/** @type {"choose"|"link"|"menu"|"wolt"|"preview"} */ ("choose"));
  const [owner, setOwner] = useState(false);
  const [consentedAt, setConsentedAt] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scan, setScan] = useState(/** @type {Record<string, any> | null} */ (null));
  const [rows, setRows] = useState(/** @type {any[]} */ ([]));
  // MEH-4590: where the rows came from, so the dashboard review shows the Wolt notes.
  const [source, setSource] = useState(/** @type {"wolt" | null} */ (null));
  // MEH-4590: how the batched read went (merged / a batch failed / past 20),
  // shown on the dashboard review with the same lines as the owner's own read.
  const [readInfo, setReadInfo] = useState(/** @type {{ merged: number, failed: boolean, capped: boolean } | null} */ (null));
  // MEH-4590: «חזרה» during a read: the answer that comes back later is dropped.
  const readGen = useRef(0);
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  const tick = (/** @type {boolean} */ checked) => {
    setOwner(checked);
    setConsentedAt(checked ? new Date().toISOString() : "");
    if (checked) setError("");
  };
  const open = (/** @type {"link"|"menu"|"wolt"} */ next) => { setMode(next); setError(""); };
  const back = () => {
    readGen.current += 1;
    setBusy(false);
    setMode("choose"); setError(""); setScan(null); setRows([]); setSource(null); setReadInfo(null);
  };
  const needOwner = () => {
    if (owner) return false;
    setError(tApi("signup_import_not_confirmed"));
    return true;
  };

  const readSite = async () => {
    if (needOwner() || !url.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.post("/register/producer/import/scan", { url: url.trim(), owner_confirmed: true });
      const parsed = ScanOut.safeParse(res.data);
      const data = parsed.success ? parsed.data : null;
      if (!data?.ok) throw new Error("failed");
      if (!scanFoundSomething(data)) { setError(t("scan_empty")); return; }
      setScan(data);
      setRows(data.products ?? []);
      setMode("preview");
    } catch (err) {
      setError(importErrorText(err, t("scan_failed")));
    } finally {
      setBusy(false);
    }
  };

  const readMenu = async (/** @type {FileList | null} */ list) => {
    const files = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (files.length === 0 || needOwner()) return;
    setBusy(true);
    setError("");
    try {
      const fd = await menuForm(files);
      if (!fd) throw { response: { status: 413 } };
      const res = await api.post("/register/producer/import/read", fd);
      const parsed = ReadOut.safeParse(res.data);
      const found = parsed.success ? parsed.data.rows : [];
      if (found.length === 0) throw new Error("empty");
      setScan(null);
      setRows(found);
      setSource(null);
      setMode("preview");
    } catch (err) {
      setError(importErrorText(err, t("read_failed")));
    } finally {
      setBusy(false);
    }
  };

  // MEH-4590: a Wolt store is 10–20 scrolled screenshots; each batch of 5 is
  // one read, and the rows are merged so a product seen twice is kept once.
  const readBatch = async (/** @type {File[]} */ batch) => {
    const fd = await menuForm(batch, "wolt");
    if (!fd) throw { response: { status: 413 } };
    const res = await api.post("/register/producer/import/read", fd);
    const parsed = ReadOut.safeParse(res.data);
    if (!parsed.success) throw new Error("shape");
    return parsed.data.rows;
  };

  const readWolt = async (/** @type {FileList | null} */ list) => {
    const files = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (files.length === 0 || needOwner()) return;
    const gen = ++readGen.current;
    setBusy(true);
    setError("");
    try {
      const out = await readMenuInBatches(files, readBatch);
      if (gen !== readGen.current) return;
      if (out.rows.length === 0) throw out.lastError ?? new Error("empty");
      setScan(null);
      setRows(out.rows);
      setSource("wolt");
      setReadInfo({ merged: out.merged, failed: out.failed, capped: out.capped });
      setMode("preview");
    } catch (err) {
      if (gen === readGen.current) setError(importErrorText(err, t("read_failed")));
    } finally {
      if (gen === readGen.current) setBusy(false);
    }
  };

  if (mode === "preview") {
    return (
      <ImportPreview scan={scan} rows={rows} onBack={back}
        onContinue={() => onApply({ scan, rows, consentedAt, source, readInfo })} />
    );
  }

  const ownerBox = (
    <Checkbox className="flex items-start gap-2 text-sm" boxClassName="mt-0.5" checked={owner}
      data-testid="import-owner-confirm" onChange={(e) => tick(e.target.checked)}>
      {t("owner_confirm")}
    </Checkbox>
  );
  const message = error && <InlineMessage size="sm" data-testid="import-error">{error}</InlineMessage>;

  if (mode === "link") {
    return (
      <form data-testid="import-link" className="space-y-4" noValidate
        onSubmit={(e) => { e.preventDefault(); if (!busy) readSite(); }}>
        <PageTitle kind="page" className="text-center">{t("link_title")}</PageTitle>
        <Input type="url" inputMode="url" dir="ltr" label={t("url_label")} helperText={t("url_hint")}
          placeholder="www.example.co.il" value={url} onChange={(e) => setUrl(e.target.value)}
          data-testid="import-url" name="website" spellCheck={false} autoComplete="url" className="text-base" />
        {ownerBox}
        {message}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy} disabled={busy || !url.trim()} data-testid="import-scan">
            {busy ? t("scanning") : t("scan_cta")}
          </Button>
          <Button type="button" variant="ghost" onClick={back}>{t("back")}</Button>
        </div>
      </form>
    );
  }

  if (mode === "menu") {
    return (
      <section data-testid="import-menu" className="space-y-4">
        <PageTitle kind="page" className="text-center">{t("menu_title")}</PageTitle>
        <p className="text-fg-muted text-center">{t("menu_body")}</p>
        {ownerBox}
        {message}
        <input ref={fileRef} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1}
          aria-hidden="true" data-testid="import-file" onChange={(e) => readMenu(e.target.files)} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" loading={busy} disabled={busy} data-testid="import-pick"
            leadingIcon={<FileArrowUp size={16} aria-hidden="true" />}
            onClick={() => { if (!needOwner()) fileRef.current?.click(); }}>
            {busy ? t("reading") : t("file_cta")}
          </Button>
          <Button type="button" variant="ghost" onClick={back}>{t("back")}</Button>
        </div>
      </section>
    );
  }

  if (mode === "wolt") {
    return (
      <section data-testid="import-wolt" className="space-y-4">
        <PageTitle kind="page" className="text-center">{t("wolt_title")}</PageTitle>
        <p className="text-fg-muted text-center">{ts("wolt_how")}</p>
        {ownerBox}
        {message}
        <input ref={fileRef} type="file" accept={ACCEPT_SCREENSHOTS} multiple className="sr-only" tabIndex={-1}
          aria-hidden="true" data-testid="import-wolt-file" onChange={(e) => readWolt(e.target.files)} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" loading={busy} disabled={busy} data-testid="import-wolt-pick"
            leadingIcon={<Storefront size={16} aria-hidden="true" />}
            onClick={() => { if (!needOwner()) fileRef.current?.click(); }}>
            {busy ? t("reading") : ts("pick")}
          </Button>
          <Button type="button" variant="ghost" onClick={back}>{t("back")}</Button>
        </div>
      </section>
    );
  }

  return (
    <section data-testid="import-opener" className="space-y-3">
      <PageTitle kind="page" className="text-center">{t("title")}</PageTitle>
      <p className="text-fg-muted text-center mb-2">{t("body")}</p>
      <Way testId="import-way-link" icon={<Globe size={24} />} title={t("link_title")} body={t("link_body")} onClick={() => open("link")} />
      <Way testId="import-way-menu" icon={<FileArrowUp size={24} />} title={t("menu_title")} body={t("menu_body")} onClick={() => open("menu")} />
      <Way testId="import-way-wolt" icon={<Storefront size={24} />} title={t("wolt_title")} body={t("wolt_body")} onClick={() => open("wolt")} />
      <Way testId="import-way-draft" icon={<HandHeart size={24} />} title={tRoot("join.draft.title")} body={t("draft_body")} href={DRAFT_HREF} />
      <div className="flex items-center gap-3 py-2 text-sm text-fg-muted" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />{t("or")}<span className="h-px flex-1 bg-border" />
      </div>
      <Button type="button" variant="outlined" className="w-full" onClick={onSkip} data-testid="import-skip">
        {t("regular")}
      </Button>
    </section>
  );
}
