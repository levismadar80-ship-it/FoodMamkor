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
 *           MEH-4073 («+ הערה למנה» under each line, LineNote)
 */

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import OrderStepper from "@/components/public/OrderStepper";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import ProductThumb from "@/components/ui/ProductThumb";
import { pickedLine } from "@/lib/order-cart";
import { variantCap } from "@/lib/daily-stock";
import { shekelsText } from "@/lib/product-orders";
import { lineKey, splitKey, variantsOf } from "@/lib/product-variants";

const THUMB_PX = 44;
const LINE_NOTE_MAX = 140; // backend/app/models/product_orders.py LINE_NOTE_MAX

/**
 * @param {{
 *   picks: Record<string, number>,
 *   byId: Map<string, any>,
 *   onChange: (key: string, qty: number) => void,
 *   notes?: Record<string, string>,
 *   onNote?: (key: string, note: string) => void,
 * }} props
 */
export default function OrderSheetLines({ picks, byId, onChange, notes = {}, onNote }) {
  return (
    <ul className="divide-y divide-border-subtle text-sm" data-testid="order-sheet-lines">
      {Object.entries(picks).map(([key, qty]) => (
        <Line key={key} pickKey={key} qty={qty} picks={picks} byId={byId} onChange={onChange} note={notes[key] ?? ""} onNote={onNote} />
      ))}
    </ul>
  );
}

/** @param {{ pickKey: string, qty: number, picks: Record<string, number>, byId: Map<string, any>, onChange: (key: string, qty: number) => void, note: string, onNote?: (key: string, note: string) => void }} props */
function Line({ pickKey, qty, picks, byId, onChange, note, onNote }) {
  const t = useTranslations("producer.detail.order_sheet");
  const line = pickedLine(byId, pickKey);
  const product = line?.product ?? byId.get(splitKey(pickKey).productId);
  // MEH-3617: «{product} · {variant}»
  const name = line?.variant ? `${product?.name} · ${line.variant.name}` : (product?.name ?? "");
  const estimate = line ? Boolean((line.variant ?? line.product).price_is_estimate) : true;
  return (
    <li className="flex items-center gap-3 py-2" data-testid="order-sheet-line">
      <ProductThumb src={product?.image_url} name={product?.name ?? ""} px={THUMB_PX} className="w-11 h-11 rounded-lg" initialClassName="text-lg" decorative />
      <span className="flex-1 min-w-0">
        <span className="block text-text">{name}</span>
        {!estimate && line && (
          <span className="block text-xs text-fg-muted" data-testid="order-sheet-line-price">
            {t("line_price", { price: shekelsText(line.unitAgorot) })}
          </span>
        )}
        {onNote && <LineNote name={name} value={note} onChange={(v) => onNote(pickKey, v)} />}
      </span>
      <OrderStepper
        product={{ id: pickKey, name, in_stock: Boolean(line), left: leftFor(line, picks) }}
        qty={qty}
        onChange={onChange}
      />
    </li>
  );
}

/**
 * MEH-4073: «+ הערה למנה» opens one short field under the line («בלי כוסברה»).
 * Open by itself when the line already holds a note.
 * @param {{ name: string, value: string, onChange: (v: string) => void }} props
 */
function LineNote({ name, value, onChange }) {
  const t = useTranslations("producer.detail.order_sheet");
  const [open, setOpen] = useState(Boolean(value));
  const [asked, setAsked] = useState(false);
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  // Focus only after her tap (not autoFocus: a line that opens with a saved note
  // must not pull the keyboard up).
  useEffect(() => {
    if (asked) box.current?.querySelector("input")?.focus();
  }, [asked]);
  if (!open) {
    return (
      <Button type="button" variant="text" size="sm" onClick={() => { setOpen(true); setAsked(true); }} className="-ms-2 self-start underline" data-testid="order-sheet-add-line-note">
        {t("add_line_note")}
      </Button>
    );
  }
  return (
    <div ref={box} className="mt-1">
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
function leftFor(line, picks) {
  if (!line) return null;
  // `left` comes with the daily-stock menu and is not in the generated type.
  const product = /** @type {any} */ (line.product);
  const variant = /** @type {any} */ (line.variant);
  if (!variant) return typeof product.left === "number" ? product.left : null;
  const others = variantsOf(product).reduce(
    (sum, other) => (other.id === variant.id ? sum : sum + (picks[lineKey(product.id, other.id)] ?? 0)),
    0,
  );
  return variantCap(variant.left ?? null, product.left ?? null, others);
}
