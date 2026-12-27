// @ts-check
"use client";
/**
 * Module:   ProductMultiBuyField
 * Purpose:  The owner's quantity deal «3 ב-100» on a saved product
 *           (26/12/2026): the deal with «להסיר», why none can be set, or a
 *           short form (how many, price of them all). Saved on its own buttons.
 *           Or a percent off from a quantity (ProductQtyPercentField.jsx): a
 *           product has one of the two.
 * Touches:  PUT / DELETE /producers/me/products/{product_id}/multi-buy.
 * Does NOT: hold the rules (backend services/product_multi_buy.py refuses with
 *           a Hebrew sentence, shown as is), price an order
 *           (lib/order-cart.js), or render on the add form.
 * Related:  components/dashboard/ProductMoreFields.jsx (mount),
 *           components/dashboard/ProductSaleField.jsx (the sibling),
 *           components/ProductPrice.jsx (what the page shows).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { formatAgorot } from "@/lib/money";
import { isWeighedUnit } from "@/lib/order-basics";
import { agorotFromInput } from "@/lib/product-orders";
import { hasOneFixedPrice } from "@/components/dashboard/ProductSaleField";
import { PercentForm, SetPercent } from "@/components/dashboard/ProductQtyPercentField";

const MAX_SHEKELS = 10_000; // the server's cap for the price of a set
const MIN_QTY = 2;
const MAX_QTY = 20;
const DEFAULT_QTY = "3";

/**
 * @typedef {{
 *   id: string,
 *   price_min?: number | string | null,
 *   price_max?: number | string | null,
 *   price_unit?: string | null,
 *   variants?: { price_agorot?: number | null }[] | null,
 *   sale?: object | null,
 *   multi_buy_qty?: number | null,
 *   multi_buy_price_agorot?: number | null,
 *   multi_buy?: { qty: number, price_agorot: number } | null,
 *   set_qty_discounts?: { min_qty: number, percent: number }[] | null,
 *   qty_discounts?: { min_qty: number, percent: number }[] | null,
 * }} DealProduct
 */

/** One exact price per unit, and no size priced on its own. @param {DealProduct} p */
function dealable(p) {
  return hasOneFixedPrice(p) && !isWeighedUnit(p.price_unit ?? null);
}

/**
 * Why a stored quantity price is not charged now, as a message key, or null.
 * The server applies one only while it still holds (services/product_multi_buy.py):
 * no sale, one fixed unit price, and a set below that many units. `applied` is
 * what it says applies.
 * @template {string} K
 * @param {DealProduct} product @param {unknown} applied @param {K} stale
 * @returns {"paused" | K | null}
 */
function notApplied(product, applied, stale) {
  if (product.sale) return "paused";
  return applied ? null : stale;
}

/** @param {{ product: DealProduct, onSaved: (product: any) => void }} props */
export default function ProductMultiBuyField({ product, onSaved }) {
  const t = useTranslations("settings.products.multi_buy");
  const [form, setForm] = useState(/** @type {"set" | "percent" | null} */ (null));
  const { multi_buy_qty: qty, multi_buy_price_agorot: price, set_qty_discounts: steps } = product;
  const saved = (/** @type {any} */ data) => {
    setForm(null);
    onSaved(data);
  };
  if (steps?.length) {
    return <SetPercent productId={product.id} steps={steps} paused={notApplied(product, product.qty_discounts, "percent_stale")} onSaved={onSaved} />;
  }
  if (qty && price) {
    return <SetDeal productId={product.id} qty={qty} price={price} paused={notApplied(product, product.multi_buy, "stale")} onSaved={onSaved} />;
  }
  if (!dealable(product)) {
    return <p className="text-xs text-fg-muted" data-testid="product-multi-buy-note">{t("not_eligible")}</p>;
  }
  if (form === "set") return <DealForm productId={product.id} onSaved={saved} onClose={() => setForm(null)} />;
  if (form === "percent") return <PercentForm productId={product.id} onSaved={saved} onClose={() => setForm(null)} />;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      <Button type="button" variant="text" size="sm" onClick={() => setForm("set")} data-testid="product-multi-buy-open">{t("open")}</Button>
      <Button type="button" variant="text" size="sm" onClick={() => setForm("percent")} data-testid="product-percent-open">{t("percent_open")}</Button>
    </div>
  );
}

/** @param {{ productId: string, qty: number, price: number, paused: "paused" | "stale" | null, onSaved: (product: any) => void }} props */
function SetDeal({ productId, qty, price, paused, onSaved }) {
  const t = useTranslations("settings.products.multi_buy");
  const tPrice = useTranslations("product_variants");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.delete(`/producers/me/products/${productId}/multi-buy`);
      onSaved(data);
    } catch {
      setError(t("remove_failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1" data-testid="product-multi-buy-set">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-text">{tPrice("multi_buy", { qty, price: formatAgorot(price) ?? "" })}</p>
        <Button type="button" variant="text" size="sm" busy={busy} onClick={remove} data-testid="product-multi-buy-remove">{t("remove")}</Button>
      </div>
      {paused && <p className="text-xs text-fg-muted" data-testid="product-multi-buy-paused">{t(paused)}</p>}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}

/**
 * The form's two values, the request and what to say when it fails.
 * @param {string} productId @param {(product: any) => void} onSaved
 */
function useDealForm(productId, onSaved) {
  const t = useTranslations("settings.products.multi_buy");
  const [qty, setQty] = useState(DEFAULT_QTY);
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    const count = Number(qty.trim());
    const agorot = agorotFromInput(price, MAX_SHEKELS);
    const countOk = Number.isInteger(count) && count >= MIN_QTY && count <= MAX_QTY;
    if (!countOk) return setError(t("qty_invalid"));
    if (agorot === null || !(agorot >= 1)) return setError(t("invalid"));
    setBusy(true);
    setError("");
    try {
      const { data } = await api.put(`/producers/me/products/${productId}/multi-buy`, { qty: count, price_agorot: agorot });
      onSaved(data);
    } catch (err) {
      const res = /** @type {any} */ (err)?.response;
      setError((res?.status === 409 && detailToMessage(res.data?.detail)) || t("save_failed"));
    } finally {
      setBusy(false);
    }
  };
  return { qty, setQty, price, setPrice, busy, error, save };
}

/** @param {{ productId: string, onSaved: (product: any) => void, onClose: () => void }} props */
function DealForm({ productId, onSaved, onClose }) {
  const t = useTranslations("settings.products.multi_buy");
  const tCommon = useTranslations("common");
  const { qty, setQty, price, setPrice, busy, error, save } = useDealForm(productId, onSaved);
  // Enter saves the deal, not the product form around it.
  const onEnter = (/** @type {import("react").KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    save();
  };
  return (
    <div className="space-y-2" data-testid="product-multi-buy-form">
      <Input size="sm" inputMode="numeric" label={t("qty_label")} value={qty} onKeyDown={onEnter}
        onChange={(e) => setQty(e.target.value)} data-testid="product-multi-buy-qty-input" />
      <Input size="sm" inputMode="decimal" label={t("price_label")} value={price} helperText={t("helper")} onKeyDown={onEnter}
        onChange={(e) => setPrice(e.target.value)} data-testid="product-multi-buy-price-input" />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outlined" size="sm" busy={busy} onClick={save} data-testid="product-multi-buy-save">{t("save")}</Button>
        <Button type="button" variant="text" size="sm" onClick={onClose} data-testid="product-multi-buy-cancel">{tCommon("undo")}</Button>
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
