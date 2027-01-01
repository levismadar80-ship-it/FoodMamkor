// @ts-check
"use client";
/**
 * Module:   ProductVariantsField
 * Purpose:  The «אפשרויות» block of the owner's product editor: sizes or
 *           flavours of one product, each with a name, an optional price, an
 *           «במלאי» switch and its place in the list. Saved on its own button,
 *           as the whole list, to PUT /products/{id}/variants.
 * Touches:  PUT /products/{product_id}/variants (owner or admin, 60/hour).
 * Does NOT: save the rest of the product — the product form's own «שמירה»
 *           does. Does NOT render on the add form: a product needs an id
 *           first, so the options are added once it is saved.
 * Related:  backend/app/routers/product_variants.py, lib/product-variants.js,
 *           components/ProductsSection.jsx (the host)
 * History:  MEH-3617 (creation)
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { ArrowDown, ArrowUp, Trash } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import OptionalMark from "@/components/ui/OptionalMark";
import RemovedRow, { useRemovedRow } from "@/components/ui/RemovedRow";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import api from "@/lib/api";
import { useSeen } from "@/lib/use-seen";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import { shekelsPlain } from "@/lib/product-orders";
import Checkbox from "@/components/ui/Checkbox";
import IconButton from "@/components/ui/IconButton";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { MARKET } from "@/lib/site-region";
import { costFieldAgorot } from "@/components/dashboard/ProductCostFields";
import { LeftText } from "@/components/dashboard/DiscountLeft";
import PriceJumpAsk, { usePriceJumpAsk } from "@/components/dashboard/PriceJumpAsk";

// MAX_VARIANTS_PER_PRODUCT (backend/app/limits.py), via lib/server-constants.json; the server holds it.
export const MAX_VARIANTS = SHARED.max_variants_per_product;
const ICON_BTN = "w-11 h-11 flex items-center justify-center rounded-full text-fg-muted hover:bg-primary/[0.06] focus-ring disabled:opacity-50";

/** @typedef {{ key: string, id: string | null, name: string, price: string, cost: string, in_stock: boolean }} Row */

/** @typedef {{ id: string, name: string, price_agorot?: number | null, cost_agorot?: number | null, in_stock: boolean }} Variant `cost_agorot` = what one costs the business; only the owner's own reads have it */

/** @param {Variant[]} variants @returns {Row[]} */
export function rowsFrom(variants) {
  return (variants || []).map((v) => ({
    key: v.id,
    id: v.id,
    name: v.name,
    price: typeof v.price_agorot !== "number" ? "" : String(agorotToShekels(v.price_agorot)),
    cost: shekelsPlain(v.cost_agorot),
    in_stock: v.in_stock,
  }));
}

// The product's own price bounds (ProductCreate.price_min), as the server holds.
const PRICE_MIN = SHARED.product_price_min;
const PRICE_MAX = SHARED.product_price_max;

/** A typed price in shekels, or NaN when it is not one. A comma counts as a point. @param {string} text */
function shekelsOf(text) {
  const clean = text.trim().replace(",", ".");
  const [whole, cents = "", ...rest] = clean.split(".");
  const digits = (/** @type {string} */ part) => [...part].every((c) => c >= "0" && c <= "9");
  const ok = whole !== "" && digits(whole) && digits(cents) && cents.length <= 2 && rest.length === 0;
  return ok ? Number(clean) : Number.NaN;
}

/**
 * Whether a named row carries a price that would not save: not a number, or
 * outside 1..10,000 ₪. Checked before the request, so «12,5» or «abc» is
 * never sent as «the product's price».
 * @param {Row[]} rows
 */
export function hasBadPrice(rows) {
  return rows.some((r) => {
    if (!r.name.trim() || r.price.trim() === "") return false;
    const p = shekelsOf(r.price);
    return !(p >= PRICE_MIN && p <= PRICE_MAX);
  });
}

/** Whether a named row carries a cost that is not an amount. @param {Row[]} rows */
const hasBadCost = (rows) => rows.some((r) => r.name.trim() && Number.isNaN(costFieldAgorot(r.cost)));

/** The id of one row's cost field, for a link that leads to it. By the row, not its place: rows move before they are saved.
 * @param {string} productId @param {string} rowKey a saved option's id */
export const variantCostId = (productId, rowKey) => `product-${productId}-variant-cost-${rowKey}`;

/** The request body: blank rows dropped, a price in agorot or null. The cost
 * travels only from the owner's form: left out, the server keeps the stored one.
 * @param {Row[]} rows @param {boolean} [withCost] */
export function bodyFrom(rows, withCost = false) {
  return {
    variants: rows
      .filter((r) => r.name.trim())
      .map((r) => ({
        ...(r.id ? { id: r.id } : {}),
        name: r.name.trim(),
        price_agorot: r.price.trim() === "" ? null : shekelsToAgorot(shekelsOf(r.price)),
        in_stock: r.in_stock,
        ...(withCost ? { cost_agorot: costFieldAgorot(r.cost) } : {}),
      })),
  };
}

/**
 * After a save: the stored rows when the form is still what was sent;
 * otherwise her rows, with the ids the server gave the new ones, so the next
 * save updates them instead of adding them again (MEH-4467).
 * @param {Row[]} now
 * @param {{ sent: Row[], stored: { id: string, name: string, price_agorot?: number | null, in_stock: boolean }[] }} saved
 * @returns {Row[]}
 */
export function rowsAfterSave(now, { sent, stored }) {
  if (JSON.stringify(now) === JSON.stringify(sent)) return rowsFrom(stored);
  // A list that came back other than she sent it (another window saved too):
  // its rows win, so `seen` never vouches for sizes she did not see.
  if (variantsKey(sent) !== variantsKey(rowsFrom(stored))) return rowsFrom(stored);
  // A new row is found by its name: the stored list may come back in another order.
  const known = new Set(sent.map((r) => r.id).filter(Boolean));
  const fresh = stored.filter((v) => !known.has(v.id));
  /** @type {Map<string, string>} */
  const idByKey = new Map();
  for (const r of sent) {
    const match = r.id ? null : fresh.find((v) => v.name === r.name.trim() && ![...idByKey.values()].includes(v.id));
    if (match) idByKey.set(r.key, match.id);
  }
  return now.map((r) => (!r.id && idByKey.has(r.key) ? { ...r, id: idByKey.get(r.key) ?? null } : r));
}

/** What a list of rows says, in any order: name, price and stock. @param {Row[]} rows */
function variantsKey(rows) {
  return JSON.stringify(rows.map((r) => [r.name.trim(), r.price === "" ? null : Number(r.price), r.in_stock]).sort());
}

/**
 * @param {{
 *   productId: string,
 *   variants?: Variant[],
 *   withCost?: boolean, // the owner's own form: asks what each option costs her
 *   productPrice?: number | null, // agorot; what an option with no price is sold for
 *   onSaved: (variants: any[], data: any) => void, // `data` also says which discounts still apply
 * }} props
 */
export default function ProductVariantsField({ productId, variants = [], withCost = false, productPrice = null, onSaved }) {
  const t = useTranslations("product_variants");
  const [rows, setRows] = useState(() => rowsFrom(variants));
  const seen = useSeen({ variants }); // MEH-3625
  const [saving, setSaving] = useState(false);
  const priceJump = usePriceJumpAsk(); // MEH-4821
  const [error, setError] = useState("");
  /** @param {number} i @param {Partial<Row>} change */
  const edit = (i, change) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...change } : r)));
  /** @param {number} i @param {number} by */
  const move = (i, by) => setRows((rs) => {
    const next = [...rs];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  });
  const removed = useRemovedRow(rows, setRows);
  const add = () => setRows((rs) => [...rs, { key: `new-${Date.now()}-${rs.length}`, id: null, name: "", price: "", cost: "", in_stock: true }]);
  const save = async () => {
    if (hasBadPrice(rows)) {
      setError(t("price_invalid"));
      return;
    }
    if (withCost && hasBadCost(rows)) {
      setError(t("cost_invalid"));
      return;
    }
    const was = new Map(variants.map((v) => [v.id, v.price_agorot]));
    const changes = rows.filter((r) => r.id && r.name.trim() && r.price.trim()).map((r) => {
      const before = was.get(/** @type {string} */ (r.id));
      return { name: r.name.trim(), before: before == null ? null : agorotToShekels(before), after: shekelsOf(r.price) };
    });
    const sure = priceJump.sure(changes);
    if (sure && !(await sure)) return;
    setSaving(true);
    removed.forget(); // a stored size that was taken off is gone once this is saved
    setError("");
    try {
      const payload = bodyFrom(rows, withCost);
      const res = await api.put(`/products/${productId}/variants`, seen.add(payload));
      const { data } = res;
      setRows((now) => rowsAfterSave(now, { sent: rows, stored: data.variants }));
      seen.open(data); // the rows now show the stored list, whoever saved it
      onSaved(data.variants, data);
      showToast.success(t("saved"));
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("save_failed"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <fieldset className="space-y-2" data-testid="product-variants-field">
      <legend className="text-sm font-medium text-text">{t("editor_title")}</legend>
      <p className="text-xs text-fg-muted">{t("editor_where")}</p>
      <p className="text-xs text-fg-muted">{t("editor_hint")}</p>
      {withCost && rows.length > 0 && <p className="text-xs text-fg-muted" data-testid="product-variant-cost-hint">{t("cost_hint")}</p>}
      {rows.map((row, i) => (
        <VariantRow key={row.key} row={row} index={i} last={i === rows.length - 1} edit={edit} move={move}
          remove={() => removed.remove(i)} t={t}>
          {withCost && <CostField id={variantCostId(productId, row.key)} row={row} productPrice={productPrice} onChange={(cost) => edit(i, { cost })} />}
        </VariantRow>
      ))}
      <RemovedRow name={rows.length < MAX_VARIANTS ? removed.gone?.name.trim() : null} row={removed.gone} onUndo={removed.putBack} />
      {rows.length >= MAX_VARIANTS && (
        <p className="text-xs text-fg-muted" data-testid="product-variant-cap">{t("cap", { max: MAX_VARIANTS })}</p>
      )}
      {/* MEH-4606: one width for both actions; the cap line is not an action, so it sits above the row. */}
      <ActionRow>
        {rows.length < MAX_VARIANTS && (
          <Button type="button" variant="outlined" size="sm" onClick={add} data-testid="product-variant-add">{t("add")}</Button>
        )}
        <Button type="button" size="sm" onClick={save} busy={saving} data-testid="product-variant-save">{t("save")}</Button>
      </ActionRow>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <PriceJumpAsk ask={priceJump.ask} />
    </fieldset>
  );
}

/** @param {{ row: Row, index: number, last: boolean, edit: (i: number, c: Partial<Row>) => void, move: (i: number, by: number) => void, remove: () => void, t: any, children?: import("react").ReactNode }} props */
function VariantRow({ row, index, last, edit, move, remove, t, children }) {
  const label = row.name || String(index + 1);
  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-border-subtle pb-2" data-testid="product-variant-edit-row">
      <div className="flex-1 min-w-[8rem]">
        <Input size="sm" label={t("name_label")} value={row.name} {...serverTextLimit(FORM_SHARED.field_max.ProductVariantIn.name)} placeholder={t("name_placeholder")}
          onChange={(e) => edit(index, { name: e.target.value })} />
      </div>
      <div className="w-28">
        <Input size="sm" label={t("price_label")} startAdornment={MARKET.currencySymbol} value={row.price} inputMode="decimal" dir="ltr" placeholder={t("price_placeholder")}
          onChange={(e) => edit(index, { price: e.target.value })} />
      </div>
      {children}
      <Checkbox
        className="flex items-center gap-1.5 text-sm text-text"
        checked={row.in_stock}
        onChange={(e) => edit(index, { in_stock: e.target.checked })}
      >
        {t("in_stock")}
      </Checkbox>
      {/* The bin is apart from the arrows, which are pressed again and again (29/12). */}
      <div className="flex flex-1 items-center">
      <IconButton className={ICON_BTN} disabled={index === 0} onClick={() => move(index, -1)} label={t("move_up", { name: label })}>
        <ArrowUp size={18} aria-hidden="true" />
      </IconButton>
      <IconButton className={ICON_BTN} disabled={last} onClick={() => move(index, 1)} label={t("move_down", { name: label })}>
        <ArrowDown size={18} aria-hidden="true" />
      </IconButton>
      <IconButton className={`${ICON_BTN} ms-auto`} onClick={remove} label={t("remove", { name: label })}>
        <Trash size={18} aria-hidden="true" />
      </IconButton>
      </div>
    </div>
  );
}

/**
 * What one of this option costs the business, and what is left from its price.
 * @param {{ id: string, row: Row, productPrice: number | null, onChange: (cost: string) => void }} props
 */
function CostField({ id, row, productPrice, onChange }) {
  const t = useTranslations("product_variants");
  const cost = costFieldAgorot(row.cost);
  const price = row.price.trim() === "" ? productPrice : shekelsToAgorot(shekelsOf(row.price));
  const known = cost !== null && !Number.isNaN(cost) && price !== null && !Number.isNaN(price);
  return (
    <>
      <div className="w-40">
        <Input id={id} size="sm" label={<>{t("cost_label")} <OptionalMark /></>} startAdornment={MARKET.currencySymbol} value={row.cost} inputMode="decimal" dir="ltr" onChange={(e) => onChange(e.target.value)} />
      </div>
      {/* A line of its own: beside the cost it pushed «במלאי» off the inputs' line. */}
      <div role="status" className="w-full md:order-last">{known && <LeftText left={price - cost} />}</div>
    </>
  );
}
