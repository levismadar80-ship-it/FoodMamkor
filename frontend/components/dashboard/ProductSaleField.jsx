// @ts-check
"use client";
/**
 * Module:   ProductSaleField
 * Purpose:  The owner's sale price on a saved product (26/12/2026): the running
 *           sale with «לסיים את המבצע», why none can open, or a short form
 *           (price, last day). Saved on its own buttons.
 * Touches:  PUT / DELETE /producers/me/products/{product_id}/sale.
 * Does NOT: ask for the regular price (the server takes the product's own),
 *           hold the rules (backend services/product_sale.py refuses with a
 *           Hebrew sentence, shown as is), or render on the add form.
 * Related:  components/dashboard/ProductMoreFields.jsx (mount),
 *           components/ProductPrice.jsx (what the page shows).
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import DateField from "@/components/ui/DateField";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import api from "@/lib/api";
import { israelWallClockToIso, parseNaiveUtc } from "@/lib/dates";
import { detailToMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { formatAgorot } from "@/lib/money";
import { addDays } from "@/lib/order-date";
import { agorotFromInput } from "@/lib/product-orders";
import { useAskFirst } from "@/lib/use-ask-first";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";

const MAX_SHEKELS = 10_000; // the cap of a product's price
const DEFAULT_DAYS = 7;
// The server allows 30 days from the start; a sale ends at 23:59, so the last
// day that always fits is 29 days ahead.
const LAST_DAY_AHEAD = 29;

/**
 * @typedef {{
 *   id: string,
 *   price_min?: number | string | null,
 *   price_max?: number | string | null,
 *   variants?: { price_agorot?: number | null }[] | null,
 *   sale?: { price_agorot: number, regular_agorot: number, ends_at: string } | null,
 *   sale_opens_at?: string | null,
 * }} SaleProduct
 */

/** One exact price and no size priced on its own. @param {SaleProduct} p */
export function hasOneFixedPrice(p) {
  if (p.price_min === null || p.price_min === undefined) return false;
  if (p.price_max !== null && p.price_max !== undefined && Number(p.price_max) !== Number(p.price_min)) return false;
  return !(p.variants || []).some((v) => typeof v.price_agorot === "number");
}

/**
 * The request to the sale route, its busy flag and the refusal to show.
 * @param {(product: any) => void} onSaved
 */
function useSaleRequest(onSaved) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** @param {() => Promise<{ data: any }>} request @param {string} fallback */
  const send = async (request, fallback) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await request();
      onSaved(data);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || fallback);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, send };
}

/** @param {{ product: SaleProduct, onSaved: (product: any) => void }} props */
export default function ProductSaleField({ product, onSaved }) {
  const t = useTranslations("settings.products.sale");
  const locale = useLocale();
  const now = useNow();
  /** @param {string} iso */
  const day = (iso) => formatDate(parseNaiveUtc(iso), locale, "dayMonthShort");
  // A form left open past the end: the server already charges the regular
  // price, so the running line goes and the wait line takes its place.
  if (product.sale && parseNaiveUtc(product.sale.ends_at) > now) {
    return <RunningSale productId={product.id} sale={product.sale} until={day(product.sale.ends_at)} onSaved={onSaved} />;
  }
  const opens = product.sale_opens_at ? parseNaiveUtc(product.sale_opens_at) : null;
  const note = !hasOneFixedPrice(product) ? t("not_eligible") : opens && opens > now ? t("wait", { date: day(String(product.sale_opens_at)) }) : null;
  if (note) return <p className="text-xs text-fg-muted" data-testid="product-sale-note">{note}</p>;
  return <SaleForm productId={product.id} onSaved={onSaved} />;
}

/** @param {{ productId: string, sale: NonNullable<SaleProduct["sale"]>, until: string, onSaved: (product: any) => void }} props */
function RunningSale({ productId, sale, until, onSaved }) {
  const t = useTranslations("settings.products.sale");
  const { busy, error, send } = useSaleRequest(onSaved);
  const { ask, question } = useAskFirst();
  const regular = formatAgorot(sale.regular_agorot) ?? "";
  const end = () => send(() => api.delete(`/producers/me/products/${productId}/sale`), t("end_failed"));
  // No «ביטול» after it: a new sale waits 30 days at the regular price.
  const askEnd = () => ask({ title: t("end_ask"), body: t("end_ask_body", { regular }), confirm: t("end"), run: end });
  return (
    <div className="space-y-2" data-testid="product-sale-running">
      <p className="text-sm text-text">
        {t("running", { price: formatAgorot(sale.price_agorot) ?? "", regular, date: until })}
      </p>
      <Button type="button" variant="outlined" size="sm" busy={busy} onClick={askEnd} data-testid="product-sale-end">{t("end")}</Button>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {question}
    </div>
  );
}

/** @param {{ productId: string, onSaved: (product: any) => void }} props */
function SaleForm({ productId, onSaved }) {
  const t = useTranslations("settings.products.sale");
  const today = useIsraelToday();
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState("");
  const [picked, setPicked] = useState("");
  const { busy, error, setError, send } = useSaleRequest(onSaved);
  const lastDay = picked || addDays(today, DEFAULT_DAYS);
  const save = () => {
    const agorot = agorotFromInput(price, MAX_SHEKELS);
    if (agorot === null || !(agorot >= 1)) return setError(t("price_invalid"));
    const body = { price_agorot: agorot, ends_at: israelWallClockToIso(`${lastDay}T23:59`) };
    return send(() => api.put(`/producers/me/products/${productId}/sale`, body), t("save_failed"));
  };
  if (!open) {
    return (
      <Button type="button" variant="outlined" size="sm" onClick={() => setOpen(true)} data-testid="product-sale-open">{t("open")}</Button>
    );
  }
  return (
    <div className="space-y-2" data-testid="product-sale-form">
      <Input size="sm" inputMode="decimal" label={t("price_label")} value={price} helperText={t("helper")}
        onChange={(e) => setPrice(e.target.value)} data-testid="product-sale-price-input"
        // Enter saves the sale, not the product form around it.
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          save();
        }} />
      <DateField label={t("until_label")} value={lastDay} onChange={setPicked} required
        min={today} max={addDays(today, LAST_DAY_AHEAD)} testId="product-sale-until" />
      <Button type="button" variant="outlined" size="sm" busy={busy} onClick={save} data-testid="product-sale-save">{t("save")}</Button>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
