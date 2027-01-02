// @ts-check
"use client";

/**
 * Module:   ListSources
 * Purpose:  Where a menu or a product list comes from (MEH-4821): one button
 *           for a photo, a PDF or an Excel file, and one field for a Google
 *           Sheets link, which opens on a press: most owners have a photo or
 *           a file. The sign-up opener and the dashboard show the same.
 * Does NOT: read anything or show an error of the read (each caller does).
 * Related:  app/[locale]/register/producer/steps/ImportOpener.jsx ·
 *           components/MenuImport.jsx · backend/app/services/menu_table.py.
 * History:  MEH-4821 (creation).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileArrowUp } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";

// The endings beside the types: a phone often sends a spreadsheet with no type.
const ACCEPT_LIST = "image/jpeg,image/png,image/webp,image/gif,application/pdf,.pdf,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.csv,text/csv";

/** A spreadsheet, by the name the phone or computer gives it. @param {File} file */
export const isTableFile = (file) => /\.(xlsx|csv)$/i.test(file.name);

/**
 * `allowed`: asked before anything is picked or sent (sign-up's ownership box).
 * @param {{ busy: "file" | "sheet" | null, busyText: string, onFiles: (files: FileList | null) => void,
 *   onSheet: (url: string) => void, allowed?: () => boolean, fileTestId?: string, pickTestId?: string }} props
 */
export default function ListSources({ busy, busyText, onFiles, onSheet, allowed = () => true, fileTestId = "list-file", pickTestId = "list-pick" }) {
  const t = useTranslations("screenshot_import");
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [url, setUrl] = useState("");
  const [asked, setAsked] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const linkRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  // The button that opened the field is gone: the focus moves to the field.
  useEffect(() => { if (linkOpen) linkRef.current?.focus(); }, [linkOpen]);
  const empty = asked && !url.trim();
  const readSheet = () => {
    if (busy) return;
    if (!url.trim()) {
      setAsked(true);
      document.getElementById("list-sheet-url")?.focus();
      return;
    }
    if (allowed()) onSheet(url.trim());
  };
  return (
    <div className="space-y-4" data-testid="list-sources">
      <Button type="button" loading={busy === "file"} loadingText={busyText} disabled={busy === "sheet"} data-testid={pickTestId}
        leadingIcon={<FileArrowUp size={16} aria-hidden="true" />}
        onClick={() => { if (allowed()) fileRef.current?.click(); }}>
        {t("list_file_cta")}
      </Button>
      {!linkOpen ? (
        <div>
          <Button type="button" variant="text" size="sm" className="-ms-3 text-link" busy={busy !== null} data-testid="list-link-open"
            onClick={() => setLinkOpen(true)}>
            {t("list_link_open")}
          </Button>
        </div>
      ) : (
      <div className="space-y-2 border-t border-border pt-4">
        <Input ref={linkRef} id="list-sheet-url" type="url" inputMode="url" dir="ltr" label={t("list_link_label")} helperText={t("list_link_help")}
          placeholder="https://docs.google.com/spreadsheets/d/…" value={url} disabled={busy !== null} spellCheck={false}
          error={empty ? t("list_link_missing") : undefined} className="text-base" data-testid="list-sheet-url"
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); readSheet(); } }} />
        <Button type="button" variant="outlined" loading={busy === "sheet"} loadingText={busyText} disabled={busy === "file"}
          data-testid="list-sheet-read" onClick={readSheet}>
          {t("list_link_cta")}
        </Button>
      </div>
      )}
      <input ref={fileRef} type="file" accept={ACCEPT_LIST} multiple className="sr-only" tabIndex={-1}
        aria-hidden="true" data-testid={fileTestId} onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
    </div>
  );
}
