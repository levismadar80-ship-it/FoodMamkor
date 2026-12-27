// @ts-check
"use client";
/**
 * Module:   ProductMultiBuyField
 * Purpose:  The owner's quantity deal «3 ב-100» on a saved product
 *           (26/12/2026): the deal with its removal (SetDeal), and the short
 *           form that sets it (DealForm: how many, price of them all). Saved on
 *           its own buttons.
 * Touches:  PUT / DELETE /producers/me/products/{product_id}/multi-buy.
 * Does NOT: hold the rules (backend services/product_multi_buy.py refuses with
 *           a Hebrew sentence, shown as is), price an order
 *           (lib/order-cart.js), or decide when it is shown
 *           (ProductDiscountField.jsx).
 * Related:  components/ProductPrice.jsx (what the page shows).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import DiscountLeft from "@/components/dashboard/DiscountLeft";
import api from "@/lib/api";
import { formatAgorot } from "@/lib/money";
import { agorotFromInput } from "@/lib/product-orders";
import { offerUndo } from "@/lib/offer-undo";
import { useDiscountRequest, useRemoveDiscount } from "@/lib/use-discount-request";

const MAX_SHEKELS = 10_000; // the server's cap for the price of a set
const MIN_QTY = 2;
const MAX_QTY = 20;
const DEFAULT_QTY = "3";

/** @param {{ productId: string, qty: number, price: number, paused: "paused" | "stale" | null, onSaved: (product: any) => void }} props */
export function SetDeal({ productId, qty, price, paused, onSaved }) {
  const t = useTranslations("settings.products.multi_buy");
  const tPrice = useTranslations("product_variants");
  const { busy, error, words, sendRemoval } = useRemoveDiscount(onSaved);
  const remove = () => sendRemoval(async () => {
    const removed = await api.delete(`/producers/me/products/${productId}/multi-buy`);
    const putBack = async () => onSaved((await api.put(`/producers/me/products/${productId}/multi-buy`, { qty, price_agorot: price })).data);
    offerUndo({ id: `multi-buy-${productId}`, ...words, undo: putBack });
    return removed;
  });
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

/** The price of one unit in the set being typed, or null until both are numbers.
 * @param {string} qty @param {string} price */
function unitInSet(qty, price) {
  const agorot = agorotFromInput(price, MAX_SHEKELS);
  const count = Number(qty.trim());
  return agorot !== null && Number.isInteger(count) && count >= MIN_QTY && count <= MAX_QTY ? agorot / count : null;
}

/**
 * The form's two values, the request and what to say when it fails.
 * @param {string} productId @param {(product: any) => void} onSaved
 */
function useDealForm(productId, onSaved) {
  const t = useTranslations("settings.products.multi_buy");
  const [qty, setQty] = useState(DEFAULT_QTY);
  const [price, setPrice] = useState("");
  const { busy, error, setError, send } = useDiscountRequest(onSaved);
  const save = async () => {
    const count = Number(qty.trim());
    const agorot = agorotFromInput(price, MAX_SHEKELS);
    const countOk = Number.isInteger(count) && count >= MIN_QTY && count <= MAX_QTY;
    if (!countOk) return setError(t("qty_invalid"));
    if (agorot === null || !(agorot >= 1)) return setError(t("invalid"));
    await send(() => api.put(`/producers/me/products/${productId}/multi-buy`, { qty: count, price_agorot: agorot }), t("save_failed"));
  };
  /** A corrected value takes the old error away. @param {(value: string) => void} set @param {string} value */
  const edit = (set, value) => {
    set(value);
    setError("");
  };
  return { qty, setQty, price, setPrice, edit, busy, error, save };
}

/** @param {{ productId: string, margin: import("@/components/dashboard/DiscountLeft").Margin, onSaved: (product: any) => void, onClose: () => void, onBusy: (busy: boolean) => void }} props */
export function DealForm({ productId, margin, onSaved, onClose, onBusy }) {
  const t = useTranslations("settings.products.multi_buy");
  const tCancel = useTranslations("settings.products.delete_confirm");
  const { qty, setQty, price, setPrice, edit, busy, error, save } = useDealForm(productId, onSaved);
  useEffect(() => onBusy(busy), [busy, onBusy]);
  // Enter saves the deal, not the product form around it.
  const onEnter = (/** @type {import("react").KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    save();
  };
  return (
    <div className="space-y-2" data-testid="product-multi-buy-form">
      <Input size="sm" inputMode="numeric" label={t("qty_label")} value={qty} onKeyDown={onEnter}
        onChange={(e) => edit(setQty, e.target.value)} data-testid="product-multi-buy-qty-input" />
      <Input size="sm" inputMode="decimal" label={t("price_label")} value={price} helperText={t("helper")} onKeyDown={onEnter}
        onChange={(e) => edit(setPrice, e.target.value)} data-testid="product-multi-buy-price-input" />
      <DiscountLeft margin={margin} after={unitInSet(qty, price)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outlined" size="sm" busy={busy} onClick={save} data-testid="product-multi-buy-save">{t("save")}</Button>
        <Button type="button" variant="text" size="sm" disabled={busy} onClick={onClose} data-testid="product-multi-buy-cancel">{tCancel("cancel")}</Button>
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
