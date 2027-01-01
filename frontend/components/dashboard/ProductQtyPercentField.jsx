// @ts-check
"use client";
/**
 * Module:   ProductQtyPercentField
 * Purpose:  A percent off from a quantity on a saved product, in up to three
 *           steps (27/12/2026): the steps that are set with their removal
 *           (SetPercent), and the form that sets them (PercentForm).
 * Touches:  PUT / DELETE /producers/me/products/{product_id}/quantity-discounts.
 * Does NOT: decide when it is shown (ProductDiscountField.jsx) or price an order (lib/order-cart.js,
 *           backend services/product_multi_buy.py).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Trash } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import ProductPreview from "@/components/dashboard/ProductPreview";
import DiscountLeft, { SizesAfter } from "@/components/dashboard/DiscountLeft";
import api from "@/lib/api";
import { afterPercent, wholeIn } from "@/lib/discount-margin";
import { offerUndo } from "@/lib/offer-undo";
import SHARED from "@/lib/server-form-constants.json";
import { withSteps } from "@/lib/product-preview";
import { useDiscountRequest } from "@/lib/use-discount-request";

const MAX_STEPS = SHARED.field_range.QtyDiscountIn.steps.max;
const QTY = SHARED.field_range.QtyDiscountStep.min_qty;
const PERCENT = SHARED.field_range.QtyDiscountStep.percent;

/** @typedef {{ min_qty: number, percent: number }} Step */
/** @typedef {{ id: number, qty: string, percent: string }} Row */

/**
 * The rows as the server takes them, or the message key of what is wrong
 * and the row it is in.
 * @param {Row[]} rows
 * @returns {{ steps: Step[] } | { problem: "percent_invalid" | "percent_rising", row: number }}
 */
function readRows(rows) {
  /** @type {Step[]} */
  const steps = [];
  for (const row of rows) {
    const min_qty = wholeIn(row.qty, QTY);
    const percent = wholeIn(row.percent, PERCENT);
    if (min_qty === null || percent === null) return { problem: "percent_invalid", row: row.id };
    const last = steps.at(-1);
    if (last && (min_qty <= last.min_qty || percent <= last.percent)) return { problem: "percent_rising", row: row.id };
    steps.push({ min_qty, percent });
  }
  return { steps };
}

/** @param {{ productId: string, steps: Step[], paused: "paused" | "percent_stale" | null, onSaved: (product: any) => void }} props */
export function SetPercent({ productId, steps, paused, onSaved }) {
  const t = useTranslations("settings.products.multi_buy");
  const tPrice = useTranslations("product_variants");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const { busy, error, send } = useDiscountRequest(onSaved);
  const url = `/producers/me/products/${productId}/quantity-discounts`;
  const putBack = async () => onSaved((await api.put(url, { steps })).data);
  const remove = () => send(async () => {
    const res = await api.delete(`/producers/me/products/${productId}/quantity-discounts`);
    offerUndo({ id: `qty-percent-${productId}`, message: t("percent_removed"), label: tCommon("undo"), failed: t("save_failed"), retry: tError("retry"), undo: putBack });
    return res;
  }, t("remove_failed"));
  return (
    <div className="space-y-1" data-testid="product-percent-set">
      {steps.map((step) => (
        <p key={step.min_qty} className="text-sm text-text">{tPrice("qty_discount", { percent: step.percent, qty: step.min_qty })}</p>
      ))}
      {paused && <p className="text-xs text-fg-muted" data-testid="product-percent-paused">{t(paused)}</p>}
      <Button type="button" variant="text" size="sm" busy={busy} onClick={remove} data-testid="product-percent-remove">{t("percent_remove")}</Button>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}

/** @param {{ productId: string, product: any, margin: import("@/components/dashboard/DiscountLeft").Margin, onSaved: (product: any) => void, onClose: () => void, onBusy: (busy: boolean) => void }} props */
export function PercentForm({ productId, product, margin, onSaved, onClose, onBusy }) {
  const t = useTranslations("settings.products.multi_buy");
  const tCommon = useTranslations("common");
  const [rows, setRows] = useState(/** @type {Row[]} */ ([{ id: 0, qty: "5", percent: "10" }]));
  const { busy, error, setError, send } = useDiscountRequest(onSaved);
  const [badRow, setBadRow] = useState(/** @type {number | null} */ (null));
  useEffect(() => onBusy(busy), [busy, onBusy]);
  /** @param {number} id @param {Partial<Row>} change */
  const edit = (id, change) => {
    setRows((all) => all.map((row) => (row.id === id ? { ...row, ...change } : row)));
    setError("");
    setBadRow(null);
  };
  /** @param {number} id */
  const drop = (id) => {
    setRows((all) => all.filter((row) => row.id !== id));
    setError("");
    setBadRow(null);
  };
  const add = () => setRows((all) => [...all, { id: Math.max(...all.map((row) => row.id)) + 1, qty: "", percent: "" }]);
  const read = readRows(rows);
  const save = async () => {
    setBadRow("problem" in read ? read.row : null);
    if ("problem" in read) return setError(t(read.problem));
    await send(() => api.put(`/producers/me/products/${productId}/quantity-discounts`, { steps: read.steps }), t("save_failed"));
  };
  // Enter saves the discount, not the product form around it.
  const onEnter = (/** @type {import("react").KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    save();
  };
  // The deepest discount typed: where the least is left.
  const deepest = Math.max(0, ...rows.map((row) => wholeIn(row.percent, PERCENT) ?? 0));
  return (
    <div className="space-y-2" data-testid="product-percent-form">
      <p className="text-xs text-fg-muted">{t("percent_helper")}</p>
      {rows.map((row) => (
        <div key={row.id} className="flex items-end gap-2" data-testid="product-percent-row">
          <div className="min-w-0 flex-1">
            <Input size="sm" inputMode="numeric" label={t("percent_from")} required invalid={badRow === row.id} value={row.qty} onKeyDown={onEnter}
              onChange={(e) => edit(row.id, { qty: e.target.value })} data-testid="product-percent-qty" />
          </div>
          <div className="min-w-0 flex-1">
            <Input size="sm" inputMode="numeric" label={t("percent_off")} required invalid={badRow === row.id} value={row.percent} onKeyDown={onEnter}
              onChange={(e) => edit(row.id, { percent: e.target.value })} data-testid="product-percent-value" />
          </div>
          {rows.length > 1 && (
            <IconButton label={t("percent_drop")} onClick={() => drop(row.id)} data-testid="product-percent-drop"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm text-fg-muted hover:text-text">
              <Trash size={18} aria-hidden="true" />
            </IconButton>
          )}
        </div>
      ))}
      {rows.length < MAX_STEPS && (
        <Button type="button" variant="text" size="sm" onClick={add} data-testid="product-percent-add">{t("percent_add")}</Button>
      )}
      {margin.sizes
        ? <SizesAfter margin={margin} percent={deepest} priceAfter={afterPercent} />
        : <DiscountLeft margin={margin} after={deepest ? afterPercent(margin.regular, deepest) : null} percent={deepest} />}
      <ProductPreview testId="discount-preview" product={withSteps(product, "steps" in read ? read.steps : null)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outlined" size="sm" busy={busy} onClick={save} data-testid="product-percent-save">{t("percent_save")}</Button>
        <Button type="button" variant="text" size="sm" busy={busy} onClick={onClose} data-testid="product-percent-cancel">{tCommon("undo")}</Button>
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
