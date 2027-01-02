// @ts-check
"use client";

/**
 * Module:   MenuImport
 * Purpose:  «העלאת תפריט» on the products card (MEH-3430). The owner picks
 *           photos or a PDF of her menu, the server reads it with Claude and
 *           returns rows, she checks and edits them here, and publishes.
 *           Placement (rule 37, decided 18/11): 0–2 products → a strip with a
 *           title and an explanation; 3+ → one secondary button.
 * Touches:  POST /producers/me/menu-import/read (multipart, nothing saved) ·
 *           POST /producers/me/menu-import/publish (creates the products).
 * Does NOT: keep the files (the read is stateless), save drafts (closing the
 *           review drops the rows), or fetch the product list — the parent
 *           reloads it through `onPublished` (ProductsSection's reloadKey).
 * Related:  backend/app/routers/menu_import.py · components/MenuReview.jsx ·
 *           components/MenuImportResult.jsx · lib/menu-image.js.
 * History:  MEH-3430 (creation); MEH-3902 (`initialRows`: the dashboard
 *           assistant hands rows it read from the owner's chat text straight
 *           to the same review); MEH-4590 (up to 20 files, read 5 at a time
 *           and merged by lib/menu-batches.js; «ייבוא מוולט» from the owner's
 *           own Wolt screenshots, MenuImportScreenshots.jsx; the WhatsApp
 *           catalog beside it: products the page already has are left out or
 *           updated, delivery rows go to the delivery card, a photo and
 *           suggested allergens per row; the review moved to MenuReview.jsx);
 *           MEH-297 (`onClosed`: the rows a new owner imported at signup are
 *           dropped from her browser once she publishes or cancels them).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { FileArrowUp } from "@phosphor-icons/react";
import api from "@/lib/api";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import { detailToMessage } from "@/lib/errors";
import { shrinkMenuImage } from "@/lib/menu-image";
import AiNotice from "@/components/AiNotice";
import ImportWay from "@/components/ImportWay";
import ListSources, { isTableFile } from "@/components/ListSources";
import PriceJumpAsk from "@/components/dashboard/PriceJumpAsk";
import { usePriceJumpAsk } from "@/lib/use-price-jump-ask"; // MEH-4821
import InlineMessage from "@/components/ui/InlineMessage";
import Box from "@/components/ui/Box";
import LongWaitNote from "@/components/ui/LongWaitNote";
import MenuReview from "@/components/MenuReview";
import MenuImportResult from "@/components/MenuImportResult";
import { draftExtras, dietFlags } from "@/components/MenuReviewRow";
import { tickedAllergens } from "@/components/MenuRowAllergens";
import { ScreenshotEntries } from "@/components/MenuImportScreenshots";
import { readMenuInBatches } from "@/lib/menu-batches";
import { uniqueDelivery } from "@/lib/menu-delivery";
import {
  ReadMyMenuProducersMeMenuImportReadPostResponse as MenuReadOut,
  PublishMyMenuProducersMeMenuImportPublishPostResponse as MenuPublishOut,
  readMyMenuProducersMeMenuImportReadPostResponseRowsItemPriceUnitDefault as DEFAULT_UNIT,
} from "@/lib/generated/api.zod";

// The ways to import are equal choices, one under the other, with the gap
// that CatalogSync's own row continues.
const ENTRY_LIST = "space-y-3";
export const STRIP_UNTIL = 2; // 0–2 products → the strip; 3+ → the button
/** @typedef {import("./MenuReview").ReadInfo} ReadInfo */
/** @type {ReadInfo} */
const NO_READ = { source: "menu", merged: 0, failed: false, capped: false, rowsCapped: false, sheetUrl: null, delivery: [] };

/** @param {any} r @param {number} i @returns {import("./MenuReviewRow").MenuDraftRow} */
function toDraft(r, i) {
  const num = (/** @type {any} */ v) => (v === null || v === undefined ? "" : String(Number(v)));
  return {
    key: `m${i}`,
    name: r.name ?? "",
    description: r.description ?? "",
    price_min: num(r.price_min),
    price_max: num(r.price_max),
    price_unit: r.price_unit ?? DEFAULT_UNIT,
    uncertain: Array.isArray(r.uncertain) ? r.uncertain : [],
    // MEH-3478: the menu heading; the server turns it into a product group.
    section: typeof r.section === "string" ? r.section : "",
    in_stock: r.in_stock !== false, // guard-ok: the stock column of a product list (MEH-4821)
    // MEH-4554 sizes; MEH-4590 diet labels written on the menu.
    ...draftExtras(r),
  };
}

/** @param {import("./MenuReviewRow").MenuDraftRow} r */
function toPayload(r) {
  const price = {
    price_min: Number(r.price_min),
    price_max: r.price_max.trim() ? Number(r.price_max) : null,
    price_unit: r.price_unit,
    ...(r.image_url ? { image_url: r.image_url } : {}),
  };
  const description = r.description.trim() || null;
  // MEH-4590: an update sends what the row's screen showed; the server keeps
  // the page's name, and its description unless it is empty.
  if (r.action === "update" && r.existing) {
    return { name: r.existing.name, description, ...price, update_id: r.existing.id };
  }
  const allergens = tickedAllergens(r);
  return {
    name: r.name.trim(),
    description,
    ...price,
    ...(r.section?.trim() ? { section: r.section.trim() } : {}),
    ...(r.variants?.length ? { variants: r.variants } : {}),
    ...(r.in_stock === false ? { in_stock: false } : {}), // guard-ok: the file's own column, saved
    ...dietFlags(r.diet ?? []),
    ...(allergens.length ? { allergens } : {}),
  };
}

/** @param {any} err @param {string} fallback */
function errorText(err, fallback) {
  const status = err?.response?.status;
  // 409 / 413 / 415 / 422 / 429 carry a specific Hebrew line (a pydantic 422
  // list does not, and falls through); anything else (503, network, a model
  // that read nothing) is the caller's fallback.
  if ([400, 409, 413, 415, 422, 429].includes(status)) {
    return detailToMessage(err.response.data?.detail) || fallback;
  }
  return fallback;
}

/** @param {File[]} files one read's batch (lib/menu-batches.js) @param {ReadInfo["source"]} source */
async function buildForm(files, source) {
  const fd = new FormData();
  // MEH-4590: the reader is told whose screenshots these are.
  if (source !== "menu") fd.append("source", source);
  let total = 0;
  for (const f of files) {
    const blob = await shrinkMenuImage(f);
    total += blob.size;
    fd.append("files", blob, f.name);
  }
  // Vercel refuses the whole body above ~4.5 MB (MEH-3399), not per file.
  return total > MAX_UPLOAD_BYTES ? null : fd;
}

/** @param {FormData} fd */
async function sendRead(fd) {
  const res = await api.post("/producers/me/menu-import/read", fd);
  // Rule 19: parse before use; a shape we don't know is a failed read.
  const parsed = MenuReadOut.safeParse(res.data);
  if (!parsed.success) throw new Error("shape");
  return parsed.data;
}

/**
 * One read of up to five files.
 * @param {File[]} batch @param {ReadInfo["source"]} source @param {string} tooBig
 */
async function readBatch(batch, source, tooBig) {
  const fd = await buildForm(batch, source);
  if (!fd) throw { response: { status: 413, data: { detail: tooBig } } };
  return sendRead(fd);
}

/** The products of a Google sheet, by its link (MEH-4821). @param {string} url */
async function readSheet(url) {
  const fd = new FormData();
  fd.append("sheet_url", url);
  return sendRead(fd);
}

/**
 * `hidden`: a product form is open. The entry point steps aside, but a read or
 * review in progress stays — closing it would drop rows the owner paid a read
 * for (review 18/11).
 * `folded`: the host's «ייבוא מוצרים» is closed (MEH-4821). Only the 3+ buttons
 * step aside; a read, its error and its result stay.
 * `initialRows`: rows already read (MenuRow shape) — open in review.
 * `onDelivery` / `onOpenDelivery` (MEH-4590): the host's delivery card takes
 * the catalog's delivery rows, and shows them; without them the result only
 * says where delivery is set.
 * `beforeWrite`: called before the menu is read against the list and before it
 *   is published (a delete that waits for its undo goes first, MEH-4467).
 * `onConnectSheet`: offered after products came from a Google sheet; `initialSheetUrl`
 *   is the sheet `initialRows` came from (MEH-4821).
 * `onClosed`: the review ended (published or cancelled).
 * `initialSource`: "wolt" when `initialRows` were read from Wolt screenshots, and
 * `initialReadInfo` how that read went (MEH-4590).
 * @param {{ productCount: number, onPublished: () => void, hidden?: boolean, folded?: boolean, initialRows?: any[] | null, initialSource?: "wolt" | null,
 *   initialReadInfo?: { merged: number, failed: boolean, capped: boolean, rowsCapped?: boolean } | null,
 *   initialSheetUrl?: string | null, onConnectSheet?: ((url: string) => Promise<string>) | null,
 *   onDelivery?: ((rows: import("@/lib/menu-delivery").DeliveryRow[]) => void) | null,
 *   onOpenDelivery?: (() => void) | null, onClosed?: () => void, beforeWrite?: () => Promise<void> | null }} props
 */
export default function MenuImport({ productCount, onPublished, hidden = false, folded = false, initialRows = null, initialSource = null, initialReadInfo = null, initialSheetUrl = null, onConnectSheet = null, onDelivery = null, onOpenDelivery = null, onClosed = undefined, beforeWrite = undefined }) {
  const t = useTranslations("settings.products.menu_import");
  const tp = useTranslations("settings.products");
  const ts = useTranslations("screenshot_import");
  const tWait = useTranslations("long_wait");
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(/** @type {{ from: "file" | "sheet", list: boolean }} */ ({ from: "file", list: false }));
  const [phase, setPhase] = useState(
    /** @type {"idle"|"reading"|"review"|"publishing"} */ (initialRows?.length ? "review" : "idle"),
  );
  const [rows, setRows] = useState(
    /** @type {import("./MenuReviewRow").MenuDraftRow[]} */ ((initialRows ?? []).map(toDraft)),
  );
  const [error, setError] = useState("");
  const [part, setPart] = useState({ n: 1, total: 1 });
  // MEH-4590: what the review says about the read: its source, rows merged,
  // a batch that failed, files past the cap, delivery rows.
  const [read, setRead] = useState(/** @type {ReadInfo} */ ({ ...NO_READ, ...(initialSource === "wolt" ? { source: "wolt" } : {}), ...(initialReadInfo ?? {}), sheetUrl: initialSheetUrl }));
  const [done, setDone] = useState(/** @type {import("./MenuImportResult").ImportDone | null} */ (null));

  /** Leave the review; `result` (when there is something to say) stays above the entry. */
  const finish = (/** @type {import("./MenuImportResult").ImportDone | null} */ result) => {
    if (result?.delivery.length) onDelivery?.(result.delivery);
    setDone(result);
    setRows([]);
    setRead(NO_READ);
    setError("");
    setPhase("idle");
  };

  /** Files, or the link of a Google sheet. @param {FileList | null} list @param {ReadInfo["source"]} [source] @param {string | null} [sheetUrl] */
  const onFiles = async (list, source = "menu", sheetUrl = null) => {
    const files = Array.from(list ?? []);
    if (files.length === 0 && !sheetUrl) return;
    const isList = sheetUrl !== null || files.every(isTableFile);
    setReading({ from: sheetUrl ? "sheet" : "file", list: isList });
    setError("");
    setDone(null);
    setPart({ n: 1, total: 1 });
    setPhase("reading");
    await beforeWrite?.();
    /** @type {import("@/lib/menu-delivery").DeliveryRow[]} */
    const seen = [];
    let rowsCapped = false;
    const out = await readMenuInBatches(/** @type {any[]} */ (sheetUrl ? [sheetUrl] : files), async (batch) => {
      const got = sheetUrl ? await readSheet(sheetUrl) : await readBatch(/** @type {File[]} */ (batch), source, tp("errors.upload_size"));
      rowsCapped = rowsCapped || got.rows_capped === true;
      seen.push(...(got.delivery ?? []));
      return got.rows;
    }, setPart);
    const delivery = uniqueDelivery(seen);
    if (out.rows.length === 0) {
      // A catalog that is all delivery rows was read; it just has no products.
      finish(delivery.length ? { created: 0, updated: 0, skipped: 0, delivery } : null);
      if (delivery.length === 0 || out.failed) setError(errorText(out.lastError, isList ? ts("list_failed") : t("failed")));
      return;
    }
    setRows(out.rows.map(toDraft));
    setRead({ source, merged: out.merged, failed: out.failed, capped: out.capped, rowsCapped, sheetUrl, delivery });
    setOpen(false);
    setPhase("review");
  };

  const priceJump = usePriceJumpAsk();
  const publish = async () => {
    setError("");
    const sent = rows.filter((r) => r.action !== "skip");
    const sure = priceJump.sure(sent.filter((r) => r.action === "update" && r.existing)
      .map((r) => ({ name: r.existing?.name, before: r.existing?.price_min, after: r.price_min }))); // guard-ok: what she is saving
    if (sure && !(await sure)) return;
    setPhase("publishing");
    try {
      await beforeWrite?.();
      const res = await api.post("/producers/me/menu-import/publish", { products: sent.map(toPayload) });
      // The products exist once the server said 201; a body we can't parse
      // still reloads the list, which is the source of truth.
      const parsed = MenuPublishOut.safeParse(res.data);
      finish(parsed.success ? {
        created: parsed.data.created,
        updated: parsed.data.updated ?? 0,
        skipped: rows.length - sent.length + parsed.data.skipped_duplicates.length,
        delivery: read.delivery,
        sheetUrl: read.sheetUrl,
      } : null);
      onClosed?.();
      onPublished();
    } catch (err) {
      // Not the read line: the rows are still here, the save is what failed.
      setError(errorText(err, tp("errors.save_failed")));
      setPhase("review");
    }
  };

  if (phase === "review" || phase === "publishing") {
    return (
      <>
        <MenuReview rows={rows} read={read} productCount={productCount} publishing={phase === "publishing"} error={error}
        onRow={(key, patch) => setRows((rs) => rs.map((x) => (x.key === key ? { ...x, ...patch } : x)))}
        onRemove={(key) => setRows((rs) => rs.filter((x) => x.key !== key))}
        onPublish={publish}
        // Closing a review drops its rows, but delivery rows are still worth offering.
        onClose={() => {
          finish(rows.every((r) => r.action === "skip") && read.delivery.length
            ? { created: 0, updated: 0, skipped: rows.length, delivery: read.delivery } : null);
          onClosed?.();
        }} />
        <PriceJumpAsk ask={priceJump.ask} />
      </>
    );
  }
  if (hidden && phase === "idle") return null;

  const strip = productCount <= STRIP_UNTIL;
  const readingText = part.total > 1 ? tWait("reading_part", part) : reading.list ? ts("list_reading") : t("reading");
  const entry = (
    <>
      {/* Above the buttons: a picked file is sent at once. */}
      <AiNotice kind="ai_fill_file" testId="menu-import-notice" />
      {/* Above the row: it touches the button that reads on every width. */}
      {phase === "reading" && <LongWaitNote part={part} />}
      <ImportWay testId="menu-entry" icon={<FileArrowUp size={24} />} title={ts("ways.menu_title")}
        body={ts("ways.menu_body")} expanded={open} controls={panelId} onClick={() => setOpen((o) => !o)} />
      {open && (
        <Box tone="tint" corner="card" bare id={panelId} data-testid="menu-panel" className="p-3">
          <ListSources busy={phase === "reading" ? reading.from : null} busyText={readingText}
            fileTestId="menu-file-input" onFiles={(list) => onFiles(list)} onSheet={(url) => onFiles(null, "menu", url)} />
          {error && <InlineMessage size="sm" className="mt-3">{error}</InlineMessage>}
        </Box>
      )}
      <ScreenshotEntries busy={phase === "reading"} busyText={readingText} onFiles={onFiles} />
      {/* By the field it is about while that is open, under the rows otherwise. */}
      {error && !open && <InlineMessage size="sm">{error}</InlineMessage>}
    </>
  );
  return (
    <>
      {done && <MenuImportResult done={done} onOpenDelivery={onDelivery ? onOpenDelivery : null} onConnectSheet={onConnectSheet} />}
      {strip ? (
        <section data-testid="menu-strip" className="mb-3">
          <p className="mb-2 text-base font-semibold text-text">{tp("import_cta")}</p>
          <div className={ENTRY_LIST}>{entry}</div>
        </section>
      ) : folded && phase === "idle" && !error ? null : (
        <div data-testid="menu-button" className={`mb-3 ${ENTRY_LIST}`}>{entry}</div>
      )}
    </>
  );
}
