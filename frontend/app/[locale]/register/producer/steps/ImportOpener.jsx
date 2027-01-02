// @ts-check
"use client";

/**
 * Module:   ImportOpener
 * Purpose:  The first screen of business signup: every way to sign up, in one
 *           list of equal rows (Sapir 31/12/2026, «מסך פתיחה אחד»): a link to
 *           the business's own website, a photo or PDF of its menu,
 *           screenshots of its own store in an ordering app (mypips, Wolt,
 *           10bis or another; «wolt» in the code, MEH-4590, Sapir 22/12 and 31/12), the one
 *           «נפתח לכם חנות אונליין» request (/recommend?mine=1, Sapir 13/12: one
 *           place and one wording for that help), or «אמלא בעצמי», the form.
 *           Market and event organizers have a link at the foot (it was on
 *           the form's first step, MEH-3656 / MEH-2917).
 *           Nothing is read until the ownership box is ticked; after a read
 *           the owner sees her page as a preview (ImportPreview), not a form.
 * Touches:  POST /register/producer/import/scan · POST /register/producer/import/read ·
 *           PostHog: which way was chosen and why a read failed, never the
 *           address or a name (docs/analytics-events.tsv).
 * Does NOT: save anything on the server, fill the form (RegisterProducerClient
 *           does, through `onApply`), keep the product rows
 *           (lib/signup-import.js does, for the dashboard review), or own
 *           which screen shows and what was read: the page does (`screen`,
 *           `goTo`, `read`), so the phone's Back walks these screens
 *           (lib/use-history-step.js) and finds the preview again.
 * Related:  backend/app/routers/signup_import.py · ./ImportPreview.jsx ·
 *           components/MenuImport.jsx (the same file shrinking and errors).
 * History:  MEH-297 + MEH-3457 (creation, 21/12/2026; QuickFood's signup
 *           opener, /mnt/project-files/quickfood-research-2026-12-21/);
 *           MEH-4590 (the Wolt way, 22/12/2026: up to 20 screenshots, read 5
 *           at a time by lib/menu-batches.js, never a Wolt link; 31/12/2026:
 *           the one opening screen, with «אמלא בעצמי» as a row).
 */

import ActionButton from "@/components/ui/ActionButton";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileArrowUp, Globe, HandHeart, NotePencil, Storefront } from "@phosphor-icons/react";
import api from "@/lib/api";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import { Link } from "@/i18n/navigation";
import { shrinkMenuImage } from "@/lib/menu-image";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import { detailToMessage } from "@/lib/errors";
import { trackEvent } from "@/lib/analytics";
import { isStoreAppLink, linkKind } from "@/lib/presence-prefill";
import { scanFoundSomething } from "@/lib/signup-import";
import { ACCEPT_SCREENSHOTS, readMenuInBatches } from "@/lib/menu-batches";
import {
  ScanForSignupRegisterProducerImportScanPostResponse as ScanOut,
  ReadForSignupRegisterProducerImportReadPostResponse as ReadOut,
} from "@/lib/generated/api.zod";
import AiNotice from "@/components/AiNotice";
import ImportWay from "@/components/ImportWay";
import ListSources, { isTableFile } from "@/components/ListSources";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import LongWaitNote from "@/components/ui/LongWaitNote";
import PageTitle from "@/components/ui/PageTitle";
import ImportPreview from "./ImportPreview";
import { useMissingFields } from "@/lib/use-missing-fields";
import { SITE_SCAN_TIMEOUT_MS } from "@/lib/presence-read";
import { uiNames } from "@/components/ui/UiNames";

const MAX_MENU_FILES = 5;
const DRAFT_HREF = "/recommend?mine=1";

/** @param {any} err @param {string} fallback */
function importErrorText(err, fallback) {
  const refused = robotRefusal(err);
  if (refused) return refused;
  const status = err?.response?.status;
  if ([400, 413, 415, 422, 429, 503].includes(status)) {
    return detailToMessage(err.response.data?.detail) || fallback;
  }
  return fallback;
}

/**
 * Why a read gave nothing, for the count: a status, or the word we threw.
 * @param {"link"|"menu"|"wolt"} way @param {any} err
 */
function trackReadFailed(way, err) {
  const reason = err?.response?.status ?? (["empty", "failed", "shape", "social", "store_app"].includes(err?.message) ? err.message : "network");
  trackEvent("producer_register_read_failed", { way, reason: String(reason) });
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

/** The rows of one read, and the note that the list was cut at its cap.
 * @param {unknown} data @returns {{ rows: any[], readInfo: ImportRead["readInfo"] }} */
function rowsRead(data) {
  const parsed = ReadOut.safeParse(data);
  if (!parsed.success) return { rows: [], readInfo: null };
  const rowsCapped = parsed.data.rows_capped === true;
  return { rows: parsed.data.rows, readInfo: rowsCapped ? { merged: 0, failed: false, capped: false, rowsCapped } : null };
}

/** The address is a social page: nothing to read there, and the draft request takes that link.
 * @param {{ onDraft: () => void }} props */
function SocialLinkNote({ onDraft }) {
  const t = useTranslations("auth.register.producer.import");
  return (
    <InlineMessage size="sm" data-testid="import-social">
      {uiNames(t.rich("social_link", {
        link: (/** @type {import("react").ReactNode} */ chunks) => <Link href={DRAFT_HREF} onClick={onDraft} data-testid="import-social-draft" className="text-link">{chunks}</Link>,
      }))}
    </InlineMessage>
  );
}

export const NOTHING_TYPED = { url: "", consentedAt: "" };

/** What a visitor can see before the form; "form" is the sign-up itself. */
export const IMPORT_SCREENS = ["form", "choose", "link", "menu", "wolt", "preview"];

/**
 * @typedef {"form"|"choose"|"link"|"menu"|"wolt"|"preview"} ImportScreen
 * @typedef {{ scan: Record<string, any> | null, rows: any[], consentedAt: string, source: "wolt" | null, readInfo: { merged: number, failed: boolean, capped: boolean, rowsCapped?: boolean } | null, from: "link"|"menu"|"wolt", sheetUrl?: string | null }} ImportRead
 *   `readInfo`: how the batched read went (MEH-4590), shown on the dashboard
 *   review; `sheetUrl`: the Google sheet it was read from, kept in this browser only, so
 *   the dashboard can offer to connect it (MEH-4821); `source`: where the rows came from; `from`: the screen that read it.
 * @typedef {{ url: string, consentedAt: string }} ImportTyped
 *   The address, and when the ownership box was ticked ("" = not ticked). The
 *   page keeps them, so Back from the filled form finds them as she left them.
 * @param {{
 *   screen: ImportScreen,
 *   goTo: (next: ImportScreen) => void,
 *   typed: ImportTyped,
 *   setTyped: (typed: ImportTyped) => void,
 *   read: ImportRead | null,
 *   setRead: (read: ImportRead) => void,
 *   onApply: (result: ImportRead) => void,
 *   onSkip: () => void,
 * }} props
 */
export default function ImportOpener({ screen, goTo, typed, setTyped, read, setRead, onApply, onSkip }) {
  const t = useTranslations("auth.register.producer.import");
  // The same words the server answers with when the box was not ticked.
  const tApi = useTranslations("error.api");
  // MEH-297: the one wording for the draft request (join.draft.title, a core subtree).
  const tRoot = useTranslations();
  // MEH-4590: the screenshot steps, shared with the dashboard (MenuImportScreenshots.jsx).
  const ts = useTranslations("screenshot_import");
  const tWait = useTranslations("long_wait");
  const { url, consentedAt } = typed;
  const owner = consentedAt !== "";
  const tMissing = useTranslations("forms.missing");
  const missing = useMissingFields([{ id: "import-url", problem: !url.trim() && tMissing("site_link") }]);
  const [busy, setBusy] = useState(false);
  const [readingSheet, setReadingSheet] = useState(false);
  const [readingList, setReadingList] = useState(false);
  const [part, setPart] = useState({ n: 1, total: 1 });
  const [error, setError] = useState("");
  // The address typed is an Instagram or Facebook page: nothing to read, and
  // «נפתח לכם חנות» takes exactly that link.
  const [social, setSocial] = useState(false);
  // MEH-4590: leaving during a read (the phone's Back too): the answer that
  // comes back later is dropped.
  const readGen = useRef(0);
  const [shown, setShown] = useState(screen);
  if (shown !== screen) {
    setShown(screen);
    setError("");
    setSocial(false);
  }
  // Also when the page is only hidden (a header link during a read): the
  // screen comes back as it was, so the button must not come back spinning.
  useEffect(() => () => { readGen.current += 1; setBusy(false); }, [screen]);
  useEffect(() => {
    if (screen === "choose") trackEvent("producer_register_opener_viewed");
  }, [screen]);
  const choose = (/** @type {"link"|"menu"|"wolt"|"draft"|"self"} */ way) => {
    trackEvent("producer_register_way_chosen", { way });
    if (way === "self") onSkip();
    else if (way !== "draft") goTo(way);
  };
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const screenRef = useRef(/** @type {any} */ (null));

  const tick = (/** @type {boolean} */ checked) => {
    setTyped({ url, consentedAt: checked ? new Date().toISOString() : "" });
    if (checked) setError("");
  };
  const back = () => goTo("choose");
  const showPreview = (/** @type {Omit<ImportRead, "consentedAt">} */ found) => {
    setRead({ ...found, consentedAt });
    goTo("preview");
  };
  const needOwner = () => {
    if (owner) return false;
    setError(tApi("signup_import_not_confirmed"));
    return true;
  };

  // One token per read, asked for on the screen she is looking at.
  const robotCheck = () => humanCheck("signup_import", screenRef.current);

  const readSite = async () => {
    if (missing.stop()) return;
    if (linkKind(url) === "social") {
      setError("");
      setSocial(true);
      trackReadFailed("link", new Error("social"));
      return;
    }
    // Never fetched: the screen that takes screenshots of such a store.
    if (isStoreAppLink(url)) {
      trackReadFailed("link", new Error("store_app"));
      goTo("wolt");
      return;
    }
    if (needOwner()) return;
    const gen = ++readGen.current;
    setBusy(true);
    setError("");
    try {
      const res = await api.post("/register/producer/import/scan", { url: url.trim(), owner_confirmed: true }, {
        timeout: SITE_SCAN_TIMEOUT_MS, // the default 15 s cut a slow site (MEH-4316)
        ...(await robotCheck())[0],
      });
      if (gen !== readGen.current) return;
      const parsed = ScanOut.safeParse(res.data);
      const data = parsed.success ? parsed.data : null;
      if (!data?.ok) throw new Error("failed");
      if (!scanFoundSomething(data)) { setError(t("scan_empty")); trackReadFailed("link", new Error("empty")); return; }
      showPreview({ scan: data, rows: data.products ?? [], source: null, readInfo: null, from: "link" });
    } catch (err) {
      if (gen !== readGen.current) return;
      setError(importErrorText(err, t("scan_failed")));
      trackReadFailed("link", err);
    } finally {
      if (gen === readGen.current) setBusy(false);
    }
  };

  /** Files, or the link of a Google sheet (MEH-4821). @param {FileList | null} list @param {string | null} [sheetUrl] */
  const readMenu = async (list, sheetUrl = null) => {
    const files = Array.from(list ?? []);
    if ((files.length === 0 && !sheetUrl) || needOwner()) return;
    const isList = sheetUrl !== null || files.every(isTableFile);
    setReadingSheet(sheetUrl !== null);
    setReadingList(isList);
    const gen = ++readGen.current;
    setBusy(true);
    setError("");
    try {
      const fd = await menuForm(files);
      if (fd && sheetUrl) fd.append("sheet_url", sheetUrl);
      if (!fd) throw { response: { status: 413 } };
      const res = await api.post("/register/producer/import/read", fd, ...(await robotCheck()));
      if (gen !== readGen.current) return;
      const { rows, readInfo } = rowsRead(res.data);
      if (rows.length === 0) throw new Error("empty");
      showPreview({ scan: null, rows, source: null, from: "menu", sheetUrl, readInfo });
    } catch (err) {
      if (gen !== readGen.current) return;
      setError(importErrorText(err, isList ? ts("list_failed") : t("read_failed")));
      trackReadFailed("menu", err);
    } finally {
      if (gen === readGen.current) setBusy(false);
    }
  };

  // MEH-4590: a Wolt store is 10–20 scrolled screenshots; each batch of 5 is
  // one read, and the rows are merged so a product seen twice is kept once.
  const readBatch = async (/** @type {File[]} */ batch) => {
    const fd = await menuForm(batch, "wolt");
    if (!fd) throw { response: { status: 413 } };
    const res = await api.post("/register/producer/import/read", fd, ...(await robotCheck()));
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
    setPart({ n: 1, total: 1 });
    setError("");
    try {
      const out = await readMenuInBatches(files, readBatch, (p) => { if (gen === readGen.current) setPart(p); });
      if (gen !== readGen.current) return;
      if (out.rows.length === 0) throw out.lastError ?? new Error("empty");
      showPreview({
        scan: null, rows: out.rows, source: "wolt", from: "wolt",
        readInfo: { merged: out.merged, failed: out.failed, capped: out.capped },
      });
    } catch (err) {
      if (gen !== readGen.current) return;
      setError(importErrorText(err, t("read_failed")));
      trackReadFailed("wolt", err);
    } finally {
      if (gen === readGen.current) setBusy(false);
    }
  };

  if (screen === "preview" && read) {
    return (
      <ImportPreview scan={read.scan} rows={read.rows} onBack={() => goTo(read.from)}
        onContinue={() => onApply(read)} />
    );
  }

  const ownerBox = (
    <Checkbox className="flex items-start gap-2 text-sm" boxClassName="mt-0.5" checked={owner}
      data-testid="import-owner-confirm" onChange={(e) => tick(e.target.checked)}>
      {t("owner_confirm")}
    </Checkbox>
  );
  // Not on the link screen: the site scan reads the page itself (services/site_scan.py), no model.
  const aiNotice = <AiNotice kind="ai_fill_file" testId="import-ai-notice" />;
  const message = error && <InlineMessage size="sm" data-testid="import-error">{error}</InlineMessage>;

  if (screen === "link") {
    return (
      <form ref={screenRef} data-testid="import-link" className="space-y-4" noValidate
        onFocus={() => startHumanCheck("signup_import")} onChange={() => startHumanCheck("signup_import")}
        onSubmit={(e) => { e.preventDefault(); if (!busy) readSite(); }}>
        <PageTitle kind="page" className="text-center">{t("link_title")}</PageTitle>
        <Input id="import-url" error={missing.of("import-url")} type="url" inputMode="url" dir="ltr" label={t("url_label")} helperText={social ? undefined : t("url_hint")}
          placeholder="www.example.co.il" value={url} onChange={(e) => { setSocial(false); setTyped({ url: e.target.value, consentedAt }); }}
          data-testid="import-url" name="website" spellCheck={false} autoComplete="url" className="text-base" />
        {ownerBox}
        {message}
        {social && <SocialLinkNote onDraft={() => choose("draft")} />}
        <ActionRow>
          <Button type="submit" loading={busy} loadingText={tWait("reading_site")} data-testid="import-scan">
            {t("scan_cta")}
          </Button>
          <ActionButton action="back" size="md" onClick={back}>{t("back")}</ActionButton>
        </ActionRow>
        {busy && <LongWaitNote />}
      </form>
    );
  }

  if (screen === "menu") {
    return (
      <section ref={screenRef} data-testid="import-menu" className="space-y-4">
        <PageTitle kind="page" className="text-center">{ts("ways.menu_title")}</PageTitle>
        <p className="text-fg-muted text-center">{ts("ways.menu_body")}</p>
        {ownerBox}
        {aiNotice}
        {uiNames(message)}
        <ListSources busy={!busy ? null : readingSheet ? "sheet" : "file"} busyText={readingList ? ts("list_reading") : t("reading")}
          fileTestId="import-file" pickTestId="import-pick" allowed={() => !needOwner()} onFiles={(list) => readMenu(list)} onSheet={(link) => readMenu(null, link)} />
        <ActionRow>
          <ActionButton action="back" size="md" onClick={back}>{t("back")}</ActionButton>
        </ActionRow>
        {busy && <LongWaitNote />}
      </section>
    );
  }

  if (screen === "wolt") {
    return (
      <section ref={screenRef} data-testid="import-wolt" className="space-y-4">
        <PageTitle kind="page" className="text-center">{ts("ways.wolt_title")}</PageTitle>
        {/* No company is named, here or anywhere on the site (Sapir 01/01/2027; SignupImportOpener.test.jsx). */}
        <p className="text-fg-muted text-center" data-testid="import-wolt-apps">{t("wolt_apps")}</p>
        <p className="text-fg-muted text-center">{ts("wolt_how")}</p>
        {ownerBox}
        {aiNotice}
        {uiNames(message)}
        <input ref={fileRef} type="file" accept={ACCEPT_SCREENSHOTS} multiple className="sr-only" tabIndex={-1}
          aria-hidden="true" data-testid="import-wolt-file" onChange={(e) => readWolt(e.target.files)} />
        <ActionRow>
          <Button type="button" loading={busy} loadingText={part.total > 1 ? tWait("reading_part", part) : t("reading")} data-testid="import-wolt-pick"
            leadingIcon={<Storefront size={16} aria-hidden="true" />}
            onClick={() => { if (!needOwner()) fileRef.current?.click(); }}>
            {ts("pick")}
          </Button>
          <ActionButton action="back" size="md" onClick={back}>{t("back")}</ActionButton>
        </ActionRow>
        {busy && <LongWaitNote part={part} />}
      </section>
    );
  }

  return (
    <section data-testid="import-opener" className="space-y-3">
      <PageTitle kind="page" className="text-center">{t("title")}</PageTitle>
      <p className="text-fg-muted text-center mb-2">{t("body")}</p>
      <ImportWay testId="import-way-link" icon={<Globe size={24} />} title={t("link_title")} body={t("link_body")} onClick={() => choose("link")} />
      <ImportWay testId="import-way-menu" icon={<FileArrowUp size={24} />} title={ts("ways.menu_title")} body={ts("ways.menu_body")} onClick={() => choose("menu")} />
      <ImportWay testId="import-way-wolt" icon={<Storefront size={24} />} title={ts("ways.wolt_title")} body={ts("ways.wolt_body")} onClick={() => choose("wolt")} />
      <ImportWay testId="import-way-draft" icon={<HandHeart size={24} />} title={tRoot("join.draft.title")} body={t("draft_body")} href={DRAFT_HREF} onClick={() => choose("draft")} />
      <ImportWay testId="import-way-self" icon={<NotePencil size={24} />} title={t("self_title")} body={t("self_body")} onClick={() => choose("self")} />
      <p className="pt-3 text-center text-sm" data-testid="register-organizer-door">
        <Link href="/register/organizer" data-testid="register-preflight-organizer-link"
          className="tap-area text-primary text-link hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {tRoot("auth.register.producer.preflight.organizer_link")}
        </Link>
      </p>
    </section>
  );
}
