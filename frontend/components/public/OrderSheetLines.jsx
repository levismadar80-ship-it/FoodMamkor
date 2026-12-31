// @ts-check
"use client";
/**
 * Module:   OrderSheetLines
 * Purpose:  The list at the top of the order sheet: one line per pick, with
 *           the product's photo, its name, its unit price and the same − n +
 *           stepper as the product row, so she changes a quantity or takes a
 *           line out without closing the sheet.
 * Does NOT: hold the picks (lib/use-order-cart.js does, through `onChange`),
 *           or close the sheet when the last line goes (lib/use-order-sheet-open.js).
 *           A price that is only an estimate (weighed, or a range) is not
 *           printed here: the row on the page and the send button already say
 *           how it is worked out, and a bare number would read as exact.
 * Related:  components/public/OrderSheet.jsx, components/public/OrderStepper.jsx,
 *           components/ui/ProductThumb.jsx, lib/order-cart.js (pickedLine)
 * History:  MEH-4002 (creation: photo, unit price and stepper per line);
 *           MEH-4073 («+ הערה למוצר» under each line, LineNote);
 *           `cartLook` for /cart (22/12); a product's minimum and step (27/12)
 */

import { useTranslations } from "next-intl";
import { Plus } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import OrderStepper from "@/components/public/OrderStepper";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import WasPrice from "@/components/WasPrice";
import { formatAgorot } from "@/lib/money";
import ProductThumb from "@/components/ui/ProductThumb";
import { dealNudge } from "@/lib/deal-nudge";
import { pickedLine } from "@/lib/order-cart";
import { productUnitLabel } from "@/lib/product-price";
import { variantCap } from "@/lib/daily-stock";
import { ANY_QUANTITY, quantityMiss, stepperRule } from "@/lib/order-quantity";
import { useManualOrder } from "@/lib/preview-mode";
import useQuantityText from "@/lib/use-quantity-text";
import { shekelsText } from "@/lib/product-orders";
import { optionsText, pickedOf, splitKey } from "@/lib/product-variants";
import { useListFold } from "@/lib/use-list-fold";
import SHARED from "@/lib/server-constants.json";

const THUMB_PX = 44;
const LINE_NOTE_MAX = SHARED.order_line_note_max;

/**
 * @param {{
 *   picks: Record<string, number>,
 *   byId: Map<string, any>,
 *   onChange: (key: string, qty: number) => void,
 *   notes?: Record<string, string>,
 *   onNote?: (key: string, note: string) => void,
 *   cartLook?: boolean,
 * }} props `cartLook`: the /cart page's lines (22/12, Sapir): the price says
 * what it is per (the price, then «ליחידה»), the stepper is outlined, and a
 * line that leaves or comes back moves the rest (lib/use-list-fold.js).
 */
export default function OrderSheetLines({ picks, byId, onChange, notes = {}, onNote, cartLook = false }) {
  const list = useListFold(Object.keys(picks), cartLook);
  // MEH-4467: a list with no photo at all is text rows. One photo keeps a cell
  // on every line, so the names start at one edge.
  const withPhotos = Object.keys(picks).some((key) => byId.get(splitKey(key).productId)?.image_url);
  // The business writing an order herself may ask for any amount.
  const manual = useManualOrder();
  const miss = manual ? null : quantityMiss(picks, byId);
  const { missLine } = useQuantityText();
  return (
    <ul ref={list} className="divide-y divide-border-subtle text-sm" data-testid="order-sheet-lines">
      {Object.entries(picks).map(([key, qty]) => (
        <Line key={key} withPhotos={withPhotos} pickKey={key} qty={qty} picks={picks} byId={byId} onChange={onChange} note={notes[key] ?? ""} onNote={onNote} cartLook={cartLook} manual={manual} missText={miss?.lastKey === key ? missLine(miss) : null} />
      ))}
    </ul>
  );
}

/** @param {{ pickKey: string, qty: number, picks: Record<string, number>, byId: Map<string, any>, onChange: (key: string, qty: number) => void, note: string, onNote?: (key: string, note: string) => void, cartLook: boolean, withPhotos: boolean, manual: boolean, missText: string | null }} props `missText`: under the product's last line, why this amount cannot be sent. */
function Line({ pickKey, qty, picks, byId, onChange, note, onNote, cartLook, withPhotos, manual, missText }) {
  const t = useTranslations("producer.detail.order_sheet");
  const tUnit = useTranslations("price_unit");
  const line = pickedLine(byId, pickKey);
  const product = line?.product ?? byId.get(splitKey(pickKey).productId);
  // MEH-3617: «{product} · {variant}»
  const name = line?.variant ? `${product?.name} · ${line.variant.name}` : (product?.name ?? "");
  // MEH-4572: two lines of one dish differ only by add-ons, so the stepper and
  // the note field are named with them.
  const picked = line ? optionsText(line.options) : "";
  const fullName = picked ? `${name} (${picked})` : name;
  const estimate = line ? Boolean((line.variant ?? line.product).price_is_estimate) : true;
  const [noteOpen, setNoteOpen] = useState(Boolean(note));
  const [asked, setAsked] = useState(false);
  return (
    <li className="py-2" data-testid="order-sheet-line">
      {/* The amount control goes under the name when the two don't fit on one
          line (enlarged text, a 320px phone), instead of running off the edge. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className={`flex flex-1 items-center gap-3 ${withPhotos ? "min-w-[min(10.5rem,100%)]" : "min-w-[min(7rem,100%)]"}`}>
        {withPhotos && <ProductThumb src={product?.image_url} name={product?.name ?? ""} px={THUMB_PX} className="w-11 h-11 rounded-lg" initialClassName="text-lg" decorative />}
        <span className="flex-1 min-w-0">
          <span className="block text-text">{name}</span>
          {picked && (
            <span className="block text-xs text-fg-muted" data-testid="order-sheet-line-options">
              {picked}
            </span>
          )}
          {!estimate && line && (
            <span className="block text-xs text-fg-muted" data-testid="order-sheet-line-price">
              {t("line_price", { price: shekelsText(line.unitAgorot) })}
              {cartLook && ` ${productUnitLabel(line.product, tUnit) ?? tUnit("unit")}`}
              <LineWas line={line} />
            </span>
          )}
          {onNote && !noteOpen && (
            <Button type="button" variant="text" size="sm" onClick={() => { setNoteOpen(true); setAsked(true); }} className="-ms-2 -my-1 min-h-touch self-start text-start underline" leadingIcon={<Plus size={14} aria-hidden="true" />} data-testid="order-sheet-add-line-note">
              {t("add_line_note")}
            </Button>
          )}
        </span>
        </div>
        <div className="ms-auto shrink-0">
        <OrderStepper
          product={{ id: pickKey, name: fullName, in_stock: Boolean(line), left: leftFor(line, picks, pickKey) }}
          qty={qty}
          onChange={onChange}
          outlined={cartLook}
          rule={manual ? ANY_QUANTITY : stepperRule(product)}
        />
        </div>
      </div>
      {missText && <InlineMessage tone="info" className="mt-2" data-testid="order-quantity-miss">{missText}</InlineMessage>}
      {line && <DealNudge picks={picks} byId={byId} pickKey={pickKey} />}
      {onNote && noteOpen && <LineNote name={fullName} value={note} focus={asked} onChange={(v) => onNote(pickKey, v)} />}
    </li>
  );
}

/**
 * Under the product's last line: how many units are missing for its quantity
 * discount. Said once per product, since all its options count together.
 * @param {{ picks: Record<string, number>, byId: Map<string, any>, pickKey: string }} props
 */
function DealNudge({ picks, byId, pickKey }) {
  const t = useTranslations("product_variants");
  const { productId } = splitKey(pickKey);
  const keys = Object.keys(picks).filter((key) => splitKey(key).productId === productId && pickedLine(byId, key));
  if (keys.at(-1) !== pickKey) return null;
  // Enough that one of its lines has the room.
  const rooms = keys.map((key) => {
    const left = leftFor(pickedLine(byId, key), picks, key);
    return left === null ? null : left - picks[key];
  });
  const room = rooms.includes(null) ? null : Math.max(...rooms.map(Number));
  const units = keys.reduce((sum, key) => sum + picks[key], 0);
  const nudge = dealNudge(byId.get(productId), units, room);
  if (!nudge) return null;
  return (
    <p className="mt-1 text-sm text-primary" data-testid="order-sheet-deal-nudge">
      {nudge.set
        ? t("nudge_set", { count: nudge.missing, qty: nudge.set.qty, price: formatAgorot(nudge.set.price_agorot) ?? "" })
        : t("nudge_percent", { count: nudge.missing, percent: nudge.percent ?? 0 })}
    </p>
  );
}

/**
 * A sale line's regular price: «במקום X», add-ons included as in the price
 * beside it. Nothing when the product is not on sale.
 * @param {{ line: NonNullable<ReturnType<typeof pickedLine>> }} props
 */
function LineWas({ line }) {
  const { sale } = /** @type {any} */ (line.product);
  if (!sale) return null;
  // A percent off sizes with their own prices: this size's two prices.
  const priced = sale.percent && line.variant ? /** @type {any} */ (line.variant) : sale;
  return (
    <>
      {" "}
      <WasPrice agorot={priced.regular_agorot + line.unitAgorot - priced.price_agorot} testId="order-sheet-line-was" />
    </>
  );
}

/**
 * MEH-4073: «+ הערה למוצר» opens one short field under the whole line, full
 * width (Wolt and 10bis give the dish note the sheet's width, not the name's
 * column: at 390 the column was ~135px). Open by itself when the line already
 * holds a note.
 * @param {{ name: string, value: string, focus: boolean, onChange: (v: string) => void }} props
 */
function LineNote({ name, value, focus, onChange }) {
  const t = useTranslations("producer.detail.order_sheet");
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  // Focus only after her tap (not autoFocus: a line that opens with a saved note
  // must not pull the keyboard up).
  useEffect(() => {
    if (focus) box.current?.querySelector("input")?.focus();
  }, [focus]);
  return (
    <div ref={box} className="mt-2">
      <Input
        size="sm"
        aria-label={`${t("line_note")}: ${name}`}
        placeholder={t("line_note_placeholder")}
        value={value}
        maxLength={LINE_NOTE_MAX}
        onChange={(event) => onChange(event.target.value)}
        data-testid="order-sheet-line-note"
      />
    </div>
  );
}

/**
 * Daily stock: the most this line can hold, as the product row counts it —
 * a variant shares its product's limit with its sibling variants.
 * @param {ReturnType<typeof pickedLine>} line
 * @param {Record<string, number>} picks
 */
function leftFor(line, picks, pickKey) {
  if (!line) return null;
  // `left` comes with the daily-stock menu and is not in the generated type.
  const product = /** @type {any} */ (line.product);
  const variant = /** @type {any} */ (line.variant);
  // MEH-4572: the same dish or size can sit on other lines with other add-ons.
  const sameProduct = pickedOf(picks, product.id, undefined, pickKey);
  if (!variant) return typeof product.left === "number" ? Math.max(0, product.left - sameProduct) : null;
  const sameSize = pickedOf(picks, product.id, variant.id, pickKey);
  const ownLeft = typeof variant.left === "number" ? Math.max(0, variant.left - sameSize) : null;
  return variantCap(ownLeft, product.left ?? null, sameProduct);
}
