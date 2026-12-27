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

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import RadioCard from "@/components/ui/RadioCard";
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
 *   variants?: { price_agorot?: number | null }[] | null,
 *   sale?: { price_agorot: number, regular_agorot: number, ends_at: string } | null,
 *   sale_opens_at?: string | null,
 *   multi_buy_qty?: number | null,
 *   multi_buy_price_agorot?: number | null,
 *   multi_buy?: { qty: number, price_agorot: number } | null,
 *   set_qty_discounts?: { min_qty: number, percent: number }[] | null,
 *   qty_discounts?: { min_qty: number, percent: number }[] | null,
 * }} DiscountProduct
 */
/** @typedef {"sale" | "set" | "percent"} Kind */
/** @typedef {{ product: DiscountProduct, cost: number | null, onAddCost: () => void, onSaved: (product: any) => void }} Props `cost` = one unit's cost in agorot, as typed in the form now */

/** @param {DiscountProduct} p */
export const hasDiscount = (p) => Boolean(p.sale || p.multi_buy_qty || p.set_qty_discounts?.length);

/** One exact price and no size priced on its own. @param {DiscountProduct} p */
function hasOneFixedPrice(p) {
  if (p.price_min === null || p.price_min === undefined) return false;
  if (p.price_max !== null && p.price_max !== undefined && Number(p.price_max) !== Number(p.price_min)) return false;
  return !(p.variants || []).some((v) => typeof v.price_agorot === "number");
}

/** @param {Props} props */
export default function ProductDiscountField({ product, cost, onAddCost, onSaved }) {
  const t = useTranslations("settings.products.discount");
  const now = useNow();
  // A form left open past the end: the server already charges the regular
  // price, so the running line goes.
  const sale = product.sale && parseNaiveUtc(product.sale.ends_at) > now ? product.sale : null;
  const quantity = Boolean(product.multi_buy_qty || product.set_qty_discounts?.length);
  return (
    <section className="space-y-2" data-testid="product-discount">
      <h4 className="font-body-sm text-sm font-semibold text-text-primary">{t("heading")}</h4>
      {sale && <RunningSale productId={product.id} sale={sale} onSaved={onSaved} />}
      {quantity && <QuantityDiscount product={product} onSale={sale !== null} onSaved={onSaved} />}
      {!sale && !quantity && <AddDiscount product={product} cost={cost} onAddCost={onAddCost} onSaved={onSaved} />}
    </section>
  );
}

/**
 * Why a stored quantity price is not charged now, as a message key, or null.
 * The server applies one only while it still holds (services/product_multi_buy.py):
 * no sale, one fixed unit price, and a set below that many units. `applied` is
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

/** @param {Props} props */
function AddDiscount({ product, cost, onAddCost, onSaved }) {
  const t = useTranslations("settings.products.discount");
  const tCommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(/** @type {Kind | null} */ (null));
  if (!hasOneFixedPrice(product)) {
    return <p className="text-xs text-fg-muted" data-testid="product-discount-note">{t("not_eligible")}</p>;
  }
  if (!open) {
    return <Button type="button" variant="outlined" size="sm" onClick={() => setOpen(true)} data-testid="product-discount-open">{t("open")}</Button>;
  }
  const close = () => {
    setOpen(false);
    setKind(null);
  };
  const saved = (/** @type {any} */ data) => {
    close();
    onSaved(data);
  };
  const form = {
    productId: product.id,
    margin: { regular: shekelsToAgorot(Number(product.price_min)), cost, onAddCost },
    onSaved: saved,
    onClose: close,
  };
  return (
    <div className="space-y-3">
      <DiscountChoice product={product} kind={kind} onPick={setKind} />
      {kind === null && <Button type="button" variant="text" size="sm" onClick={close} data-testid="product-discount-cancel">{tCommon("undo")}</Button>}
      {kind === "sale" && <SaleForm {...form} />}
      {kind === "set" && <DealForm {...form} />}
      {kind === "percent" && <PercentForm {...form} />}
    </div>
  );
}

/** What the owner wants, in two groups; a choice that is closed now says why. @param {{ product: DiscountProduct, kind: Kind | null, onPick: (kind: Kind) => void }} props */
function DiscountChoice({ product, kind, onPick }) {
  const t = useTranslations("settings.products.discount");
  const locale = useLocale();
  const now = useNow();
  const opens = product.sale_opens_at ? parseNaiveUtc(product.sale_opens_at) : null;
  const wait = opens && opens > now ? t("sale_wait", { date: formatDate(opens, locale, "dayMonthShort") }) : null;
  const weighed = isWeighedUnit(product.price_unit ?? null) ? t("weighed") : null;
  /** @param {Kind} id @param {string | null} closed why it can't be picked now */
  const card = (id, closed) => (
    <RadioCard key={id} id={`discount-${product.id}-${id}`} name={`discount-${product.id}`} value={id}
      label={t(`${id}_label`)} hint={closed ?? t(`${id}_hint`)} checked={kind === id} disabled={closed !== null} onPick={onPick} />
  );
  return (
    <>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-text">{t("goal_time")}</legend>
        {card("sale", wait)}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-text">{t("goal_more")}</legend>
        {card("set", weighed)}
        {card("percent", weighed)}
      </fieldset>
    </>
  );
}
