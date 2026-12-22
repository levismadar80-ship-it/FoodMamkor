// @ts-check
"use client";

/**
 * Module:   MenuImportWolt
 * Purpose:  «ייבוא מוולט» beside «העלו תפריט» (MEH-4590, Sapir's pick 21/12).
 *           A disclosure: closed it is one button; open it says how to
 *           screenshot the owner's own Wolt store and picks the screenshots,
 *           which MenuImport reads through the same menu reader
 *           (`source=wolt`). Also the two notes the review screen shows for
 *           a Wolt read (photos, prices).
 * Does NOT: take a Wolt link or fetch Wolt — Wolt IL terms 12.3 forbid
 *           automated access, so the screenshots are the only input; crop
 *           photos out of a screenshot (too small, and Wolt owns them, 12.1).
 * Related:  components/MenuImport.jsx · lib/menu-batches.js ·
 *           backend/app/services/menu_reader.py _WOLT_RULES.
 * History:  MEH-4590 (creation; the how-to, the pick and the notes moved to
 *           the `wolt_import` namespace for the signup opener's Wolt way).
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Storefront } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import { ACCEPT_SCREENSHOTS } from "@/lib/menu-batches";
import InlineMessage from "@/components/ui/InlineMessage";


/**
 * @param {{ busy: boolean, onFiles: (files: FileList | null) => void }} props
 */
export function WoltEntry({ busy, onFiles }) {
  const t = useTranslations("settings.products.menu_import");
  // MEH-4590: the how-to and the pick are shared with the signup opener.
  const tw = useTranslations("wolt_import");
  const [open, setOpen] = useState(false);
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const panelId = useId();
  // A fragment: the button and the panel are items of the caller's flex row,
  // so opening the panel puts it on a row of its own under both buttons
  // without moving them.
  return (
    <>
      <Button type="button" variant="text" size="sm" aria-expanded={open} aria-controls={panelId}
        data-testid="wolt-entry"
        leadingIcon={<Storefront size={16} aria-hidden="true" />} onClick={() => setOpen((o) => !o)}>
        {t("wolt_button")}
      </Button>
      {open && (
        <div id={panelId} data-testid="wolt-panel" className="basis-full rounded-lg bg-primary/5 p-3">
          <p className="text-sm font-semibold text-text">{t("wolt_title")}</p>
          <p className="text-sm text-fg-muted mt-1 mb-3">{tw("how")}</p>
          <Button type="button" variant="outlined" size="sm" loading={busy} disabled={busy}
            onClick={() => inputRef.current?.click()}>
            {busy ? t("reading") : tw("pick")}
          </Button>
          <input ref={inputRef} type="file" accept={ACCEPT_SCREENSHOTS} multiple className="sr-only"
            tabIndex={-1} aria-hidden="true" data-testid="wolt-file-input"
            onChange={(e) => {
              onFiles(e.target.files);
              e.target.value = "";
            }} />
        </div>
      )}
    </>
  );
}

/** The review screen's two lines for rows read from Wolt screenshots. */
export function WoltReviewNotes() {
  const t = useTranslations("wolt_import");
  return (
    <div data-testid="wolt-notes" className="space-y-1">
      <InlineMessage tone="info" size="xs">{t("prices")}</InlineMessage>
      <InlineMessage tone="info" size="xs">{t("photos")}</InlineMessage>
    </div>
  );
}
