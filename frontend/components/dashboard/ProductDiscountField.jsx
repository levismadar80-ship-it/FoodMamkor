// @ts-check
"use client";
/**
 * Module:   ProductDiscountField
 * Purpose:  The one place for a discount on a saved product (27/12/2026, Sapir:
 *           three separate buttons confuse). One button, then what the owner
 *           wants: a lower price for a while, or that people buy more units;
 *           then the short form of that discount. A product with a discount
 *           shows it and how to take it off, and no way to add a second one.
 * Does NOT: hold the forms (ProductSaleField, ProductMultiBuyField,
 *           ProductQtyPercentField) or the rules (the server refuses with a
 *           Hebrew sentence), or render on the add form.
 * Related:  components/dashboard/ProductMoreFields.jsx (mount),
 *           components/dashboard/DiscountLeft.jsx (what is left per unit).
 */

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import RadioCard from "@/components/ui/RadioCard";
import DiscountShare from "@/components/dashboard/DiscountShare";
import { DealForm, SetDeal } from "@/components/dashboard/ProductMultiBuyField";
import { PercentForm, SetPercent } from "@/components/dashboard/ProductQtyPercentField";
import { RunningSale, SaleForm } from "@/components/dashboard/ProductSaleField";
import { parseNaiveUtc } from "@/lib/dates";
import { formatDate } from "@/lib/format-date";
import { shekelsToAgorot } from "@/lib/money";
import { isWeighedUnit } from "@/lib/order-basics";
import { useNow } from "@/lib/use-israel-today";

/**
 * @typedef {{
 *   id: string,
 *   price_min?: number | string | null,
 *   price_max?: number | string | null,
 *   price_unit?: string | null,
 *   variants?: { id: string, name: string, price_agorot?: number | null, cost_agorot?: number | null }[] | null,
 *   sale?: import("@/components/dashboard/ProductSaleField").OwnSale | null,
 *   sale_opens_at?: string | null,
 *   multi_buy_qty?: number | null,
 *   multi_buy_price_agorot?: number | null,
 *   multi_buy?: { qty: number, price_agorot: number } | null,
 *   set_qty_discounts?: { min_qty: number, percent: number }[] | null,
 *   qty_discounts?: { min_qty: number, percent: number }[] | null,
 * }} DiscountProduct
 */
/** @typedef {"sale" | "set" | "percent"} Kind */
/** @typedef {{ product: DiscountProduct, cost: number | null, priceEdited?: boolean, onAddCost: () => void, onSaved: (product: any) => void, sharePage?: import("@/components/dashboard/DiscountShare").SharePage | null }} Props `sharePage` = set when customers can open the page and see this product; `cost` = one unit's cost in agorot, as typed in the form now; `priceEdited` = the form around holds another price, not saved yet */

/** @param {DiscountProduct} p */
export const hasDiscount = (p) => Boolean(p.sale || p.multi_buy_qty || p.set_qty_discounts?.length);

/** The product's own price in agorot when it is one exact number, options aside. @param {DiscountProduct} p */
export function ownPrice(p) {
  if (p.price_min === null || p.price_min === undefined) return null;
  if (p.price_max !== null && p.price_max !== undefined && Number(p.price_max) !== Number(p.price_min)) return null;
  return shekelsToAgorot(Number(p.price_min));
}

/** Each option with the price it is sold for (null when that is not exact) and its cost. @param {DiscountProduct} p */
const optionsOf = (p) => (p.variants || []).map((v) => ({ id: v.id, name: v.name, price: v.price_agorot ?? ownPrice(p), cost: v.cost_agorot ?? null }));

/** The options when at least one has a price of its own, else null. @param {DiscountProduct} p */
const optionPrices = (p) => ((p.variants || []).some((v) => typeof v.price_agorot === "number") ? optionsOf(p) : null);

/** @param {DiscountProduct} p */
function hasExactPrices(p) {
  const options = optionPrices(p);
  return options ? options.every((o) => o.price !== null) : ownPrice(p) !== null;
}

/** @param {unknown} raw */
const priceOrNull = (raw) => (raw === null || raw === undefined || raw === "" ? null : Number(raw));

/** Whether the form holds a price or a unit that differs from the saved product: a discount counts from the saved one.
 * @param {Record<string, any>} form @param {DiscountProduct} p */
export const isPriceEdited = (form, p) =>
  priceOrNull(form.price_min) !== priceOrNull(p.price_min) || priceOrNull(form.price_max) !== priceOrNull(p.price_max) || (form.price_unit || "unit") !== (p.price_unit || "unit");

/** @param {Props} props */
export default function ProductDiscountField({ product, cost, priceEdited, onAddCost, onSaved: onSavedProduct, sharePage }) {
  const t = useTranslations("settings.products.discount");
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  // The pressed button goes away after a save, a removal or «ביטול»; focus
  // moves to the heading of this part, not to the top of the page.
  const refocus = () => heading.current?.focus();
  const onSaved = (/** @type {any} */ data) => {
    refocus();
    onSavedProduct(data);
  };
  const now = useNow();
  // A form left open past the end: the server already charges the regular
  // price, so the running line goes. A quantity price stays «paused» until the
  // product is loaded again, since what applies to it was read during the sale.
  const sale = product.sale && parseNaiveUtc(product.sale.ends_at) > now ? product.sale : null;
  const quantity = Boolean(product.multi_buy_qty || product.set_qty_discounts?.length);
  return (
    <section className="space-y-2" data-testid="product-discount">
      <h4 ref={heading} tabIndex={-1} className="font-body-sm text-sm font-semibold text-text-primary focus:outline-none">{t("heading")}</h4>
      {sale && <RunningSale productId={product.id} sale={sale} onSaved={onSaved} />}
      {quantity && <QuantityDiscount product={product} onSale={Boolean(product.sale)} onSaved={onSaved} />}
      {sharePage && (sale || !product.sale) && <DiscountShare product={product} page={sharePage} />}
      {!sale && !quantity && <AddDiscount product={product} cost={cost} priceEdited={priceEdited} onAddCost={onAddCost} onSaved={onSaved} onCancel={refocus} />}
    </section>
  );
}

/**
 * Why a stored quantity price is not charged now, as a message key, or null.
 * The server applies one only while it still holds (services/product_multi_buy.py):
 * no sale, a fixed unit price (or one for each option, for a percent), and a set below that many units. `applied` is
 * what it says applies.
 * @template {string} K
 * @param {boolean} onSale @param {unknown} applied @param {K} stale
 * @returns {"paused" | K | null}
 */
function notApplied(onSale, applied, stale) {
  if (onSale) return "paused";
  return applied ? null : stale;
}

/** @param {{ product: DiscountProduct, onSale: boolean, onSaved: (product: any) => void }} props */
function QuantityDiscount({ product, onSale, onSaved }) {
  const { multi_buy_qty: qty, multi_buy_price_agorot: price, set_qty_discounts: steps } = product;
  if (steps?.length) {
    return <SetPercent productId={product.id} steps={steps} paused={notApplied(onSale, product.qty_discounts, "percent_stale")} onSaved={onSaved} />;
  }
  if (!qty || !price) return null;
  return <SetDeal productId={product.id} qty={qty} price={price} paused={notApplied(onSale, product.multi_buy, "stale")} onSaved={onSaved} />;
}

/** @typedef {Record<Kind, string | null>} Closed why each choice can't be picked now, or null */

/** @param {DiscountProduct} product @returns {Closed} */
function useClosed(product) {
  const t = useTranslations("settings.products.discount");
  const locale = useLocale();
  const now = useNow();
  const opens = product.sale_opens_at ? parseNaiveUtc(product.sale_opens_at) : null;
  const weighed = isWeighedUnit(product.price_unit ?? null) ? t("weighed") : null;
  return {
    sale: opens && opens > now ? t("sale_wait", { date: formatDate(opens, locale, "dayMonthShort") }) : null,
    set: optionPrices(product) ? t("one_price") : weighed,
    percent: weighed,
  };
}

/** @param {Props & { onCancel: () => void }} props */
function AddDiscount({ product, cost, priceEdited, onAddCost, onSaved, onCancel }) {
  const t = useTranslations("settings.products.discount");
  const [open, setOpen] = useState(false);
  const closed = useClosed(product);
  const notes = blockers(product, Boolean(priceEdited), closed, t);
  if (notes.length > 0) {
    return <div className="space-y-1" data-testid="product-discount-note">{notes.map((note) => <p key={note} className="text-xs text-fg-muted">{note}</p>)}</div>;
  }
  if (!open) {
    return <Button type="button" variant="outlined" size="sm" onClick={() => setOpen(true)} leadingIcon={<Plus size={16} aria-hidden="true" />} data-testid="product-discount-open">{t("open")}</Button>;
  }
  const close = () => {
    setOpen(false);
    onCancel();
  };
  const sizes = /** @type {import("@/components/dashboard/DiscountLeft").SizePrice[] | null} */ (optionPrices(product)); // each has a price: `blockers`
  // Options sold at the product's price still cost her different sums.
  const flavours = /** @type {import("@/components/dashboard/DiscountLeft").SizePrice[] | null} */ (!sizes && product.variants?.length ? optionsOf(product) : null);
  const margin = { regular: ownPrice(product) ?? 0, cost, onAddCost, sizes, flavours };
  return <DiscountForm productId={product.id} margin={margin} closed={closed} onSaved={(data) => { setOpen(false); onSaved(data); }} onClose={close} />;
}

/** What stands in the way of any discount; empty when the button can open.
 * @param {DiscountProduct} product @param {boolean} priceEdited @param {Closed} closed @param {(key: string) => string} t
 * @returns {string[]} */
function blockers(product, priceEdited, closed, t) {
  if (priceEdited) return [t("price_edited")];
  if (!hasExactPrices(product)) return [t("not_eligible")];
  const { sale, set, percent } = closed;
  return sale && set && percent ? [...new Set([sale, set, percent])] : [];
}

const FORMS = { sale: SaleForm, set: DealForm, percent: PercentForm };

/**
 * What the owner wants, in two groups, then that discount's short form. A
 * choice that is closed now says why.
 * @param {{ productId: string, margin: import("@/components/dashboard/DiscountLeft").Margin, closed: Closed, onSaved: (product: any) => void, onClose: () => void }} props
 */
function DiscountForm({ productId, margin, closed, onSaved, onClose }) {
  const t = useTranslations("settings.products.discount");
  const tCommon = useTranslations("common");
  const [kind, setKind] = useState(/** @type {Kind | null} */ (null));
  const [busy, setBusy] = useState(false);
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => /** @type {HTMLElement | null | undefined} */ (box.current?.querySelector("input:not(:disabled)"))?.focus(), []);
  const Form = kind && FORMS[kind];
  // A sale on a product whose options have their own prices is a percent.
  const text = (/** @type {Kind} */ id) => (id === "sale" && margin.sizes ? "sale_percent" : id);
  /** @param {Kind} id @param {string | null} why */
  const card = (id, why) => (
    <RadioCard key={id} id={`discount-${productId}-${id}`} name={`discount-${productId}`} value={id}
      label={t(`${text(id)}_label`)} hint={why ?? t(`${text(id)}_hint`)} checked={kind === id} disabled={why !== null || busy} onPick={setKind} />
  );
  return (
    <div ref={box} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-text">{t("goal_time")}</legend>
        {card("sale", closed.sale)}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-text">{t("goal_more")}</legend>
        {card("set", closed.set)}
        {card("percent", closed.percent)}
      </fieldset>
      {Form
        ? <Form productId={productId} margin={margin} onSaved={onSaved} onClose={onClose} onBusy={setBusy} />
        : <Button type="button" variant="text" size="sm" onClick={onClose} data-testid="product-discount-cancel">{tCommon("undo")}</Button>}
    </div>
  );
}
