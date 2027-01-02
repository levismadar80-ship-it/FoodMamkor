// @ts-check
"use client";

/**
 * Module:   MenuImportScreenshots
 * Purpose:  «ייבוא מוולט» and «ייבוא מקטלוג וואטסאפ» beside «העלאת תפריט»
 *           (MEH-4590). Two buttons and one panel: the open one says how to
 *           screenshot the owner's own Wolt store or WhatsApp catalog and
 *           picks the screenshots, which MenuImport reads through the same
 *           menu reader (`source=wolt` / `source=whatsapp`). Also the notes
 *           the review screen shows for such a read (photos, Wolt prices).
 * Does NOT: take a link or fetch either site — Wolt IL terms 12.3 forbid
 *           automated access and a wa.me/c/ catalog has no public API, so the
 *           screenshots are the only input; crop photos out of a screenshot
 *           (too small, and Wolt owns them, 12.1): the owner attaches the
 *           original beside each row (MenuRowPhoto.jsx).
 * Related:  components/MenuImport.jsx · lib/menu-batches.js ·
 *           backend/app/services/menu_reader.py _SOURCE_RULES.
 * History:  MEH-4590 (creation as MenuImportWolt; the WhatsApp catalog joined
 *           it and the file took this name).
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Storefront, WhatsappLogo } from "@phosphor-icons/react";
import ImportWay from "@/components/ImportWay";
import Button from "@/components/ui/Button";
import Box from "@/components/ui/Box";
import InlineMessage from "@/components/ui/InlineMessage";
// MEH-4590: one owner for the screenshot types, shared with the signup opener.
import { ACCEPT_SCREENSHOTS } from "@/lib/menu-batches";

/** @typedef {"wolt" | "whatsapp"} ShotSource */

/** @type {{ source: ShotSource, Icon: import("@phosphor-icons/react").Icon }[]} */
const SOURCES = [
  { source: "wolt", Icon: Storefront },
  { source: "whatsapp", Icon: WhatsappLogo },
];

/**
 * @param {{ busy: boolean, busyText: string, onFiles: (files: FileList | null, source: ShotSource) => void }} props
 */
export function ScreenshotEntries({ busy, busyText, onFiles }) {
  // MEH-4590: the how-to and pick strings are shared with the signup opener.
  const ts = useTranslations("screenshot_import");
  const [open, setOpen] = useState(/** @type {ShotSource | null} */ (null));
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const panelId = useId();
  return SOURCES.map(({ source, Icon }) => (
    <div key={source}>
      <ImportWay testId={`${source}-entry`} icon={<Icon size={24} />} title={ts(`ways.${source}_title`)} body={ts(`ways.${source}_body`)}
        expanded={open === source} controls={panelId} onClick={() => setOpen((o) => (o === source ? null : source))} />
      {open === source && (
        <Box tone="tint" corner="card" bare id={panelId} data-testid={`${source}-panel`} className="mt-2 p-3">
          <p className="text-sm text-fg-muted mb-3">{ts(`${source}_how`)}</p>
          <Button type="button" variant="outlined" size="sm" loading={busy} loadingText={busyText} disabled={busy}
            onClick={() => inputRef.current?.click()}>
            {ts("pick")}
          </Button>
          <input ref={inputRef} type="file" accept={ACCEPT_SCREENSHOTS} multiple className="sr-only"
            tabIndex={-1} aria-hidden="true" data-testid={`${source}-file-input`}
            onChange={(e) => {
              onFiles(e.target.files, source);
              e.target.value = "";
            }} />
        </Box>
      )}
    </div>
  ));
}

/**
 * The review screen's lines for rows read from screenshots.
 * @param {{ source: ShotSource }} props
 */
export function ScreenshotNotes({ source }) {
  const t = useTranslations("settings.products.menu_import");
  return (
    <div data-testid={`${source}-notes`} className="space-y-1">
      {source === "wolt" && <InlineMessage tone="info" size="xs">{t("wolt_prices")}</InlineMessage>}
      <InlineMessage tone="info" size="xs">{t("photos_note")}</InlineMessage>
    </div>
  );
}
