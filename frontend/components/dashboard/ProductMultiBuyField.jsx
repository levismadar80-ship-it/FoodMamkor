// @ts-check
"use client";
/**
 * Module:   ProductMultiBuyField
 * Purpose:  The owner's quantity deal «3 ב-100» on a saved product
 *           (26/12/2026): the deal with «להסיר», why none can be set, or a
 *           short form (how many, price of them all). Saved on its own buttons.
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
 * }} DealProduct
 */

/** One exact price per unit, and no size priced on its own. @param {DealProduct} p */
function eligible(p) {
  if (p.price_min === null || p.price_min === undefined || isWeighedUnit(p.price_unit ?? null)) return false;
  if (p.price_max !== null && p.price_max !== undefined && Number(p.price_max) !== Number(p.price_min)) return false;
  return !(p.variants || []).some((v) => typeof v.price_agorot === "number");
}

/** @param {{ product: DealProduct, onSaved: (product: any) => void }} props */
export default function ProductMultiBuyField({ product, onSaved }) {
  const t = useTranslations("settings.products.multi_buy");
  const { multi_buy_qty: qty, multi_buy_price_agorot: price } = product;
  if (qty && price) {
    return <SetDeal productId={product.id} qty={qty} price={price} paused={Boolean(product.sale)} onSaved={onSaved} />;
  }
  if (!eligible(product)) {
    return <p className="text-xs text-fg-muted" data-testid="product-multi-buy-note">{t("not_eligible")}</p>;
  }
  return <DealForm productId={product.id} onSaved={onSaved} />;
}

/** @param {{ productId: string, qty: number, price: number, paused: boolean, onSaved: (product: any) => void }} props */
function SetDeal({ productId, qty, price, paused, onSaved }) {
  const t = useTranslations("settings.products.multi_buy");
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
        <p className="text-sm text-text">{t("running", { qty, price: formatAgorot(price) ?? "" })}</p>
        <Button type="button" variant="text" size="sm" busy={busy} onClick={remove} data-testid="product-multi-buy-remove">{t("remove")}</Button>
      </div>
      {paused && <p className="text-xs text-fg-muted" data-testid="product-multi-buy-paused">{t("paused")}</p>}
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
  return { qty, setQty, price, setPrice, busy, error, setError, save };
}

/** @param {{ productId: string, onSaved: (product: any) => void }} props */
function DealForm({ productId, onSaved }) {
  const t = useTranslations("settings.products.multi_buy");
  const [open, setOpen] = useState(false);
  const { qty, setQty, price, setPrice, busy, error, setError, save } = useDealForm(productId, onSaved);
  // Enter saves the deal, not the product form around it.
  const onEnter = (/** @type {import("react").KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    save();
  };
  const close = () => {
    setError("");
    setOpen(false);
  };
  if (!open) {
    return (
      <Button type="button" variant="text" size="sm" onClick={() => setOpen(true)} data-testid="product-multi-buy-open">{t("open")}</Button>
    );
  }
  return (
    <div className="space-y-2" data-testid="product-multi-buy-form">
      <Input size="sm" inputMode="numeric" label={t("qty_label")} value={qty} onKeyDown={onEnter}
        onChange={(e) => setQty(e.target.value)} data-testid="product-multi-buy-qty-input" />
      <Input size="sm" inputMode="decimal" label={t("price_label")} value={price} helperText={t("helper")} onKeyDown={onEnter}
        onChange={(e) => setPrice(e.target.value)} data-testid="product-multi-buy-price-input" />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" busy={busy} onClick={save} data-testid="product-multi-buy-save">{t("save")}</Button>
        <Button type="button" variant="text" size="sm" onClick={close} data-testid="product-multi-buy-cancel">{t("cancel")}</Button>
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
