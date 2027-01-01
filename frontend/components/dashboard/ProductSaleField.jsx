// @ts-check
"use client";
/**
 * Module:   ProductSaleField
 * Purpose:  The owner's sale price on a saved product (26/12/2026): the running
 *           sale with «לסיים את המבצע» (RunningSale), and the short form that
 *           opens one (SaleForm: price and last day, or a percent off every
 *           option when they have prices of their own). Saved on its own buttons.
 * Touches:  PUT / DELETE /producers/me/products/{product_id}/sale.
 * Does NOT: ask for the regular price (the server takes the product's own),
 *           hold the rules (backend services/product_sale.py refuses with a
 *           Hebrew sentence, shown as is), or decide when it is shown
 *           (ProductDiscountField.jsx).
 * Related:  components/ProductPrice.jsx (what the page shows).
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import DateField from "@/components/ui/DateField";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import ProductPreview from "@/components/dashboard/ProductPreview";
import DiscountLeft, { SizesAfter } from "@/components/dashboard/DiscountLeft";
import api from "@/lib/api";
import { israelWallClockToIso, parseNaiveUtc } from "@/lib/dates";
import { formatDate } from "@/lib/format-date";
import { formatAgorot } from "@/lib/money";
import { addDays } from "@/lib/order-date";
import { salePriceAfter, wholeIn } from "@/lib/discount-margin";
import { agorotFromInput } from "@/lib/product-orders";
import { withSale, withSizesSale } from "@/lib/product-preview";
import { useAskFirst } from "@/lib/use-ask-first";
import { useDiscountRequest } from "@/lib/use-discount-request";
import useIsraelToday from "@/lib/use-israel-today";
import { MARKET } from "@/lib/site-region";

const MAX_SHEKELS = 10_000; // the cap of a product's price
const DEFAULT_DAYS = 7;
// The server allows 30 days from the start; a sale ends at 23:59, so the last
// day that always fits is 29 days ahead.
const LAST_DAY_AHEAD = 29;
const PERCENT = { min: 1, max: 90 };

/** @typedef {{ price_agorot: number, regular_agorot: number, ends_at: string, percent?: number | null }} OwnSale */

/** @param {{ productId: string, sale: OwnSale, onSaved: (product: any) => void }} props */
export function RunningSale({ productId, sale, onSaved }) {
  const t = useTranslations("settings.products.sale");
  const until = formatDate(parseNaiveUtc(sale.ends_at), useLocale(), "dayMonthShort");
  const { busy, error, send } = useDiscountRequest(onSaved);
  const { ask, question } = useAskFirst();
  const regular = formatAgorot(sale.regular_agorot) ?? "";
  const end = () => send(() => api.delete(`/producers/me/products/${productId}/sale`), t("end_failed"));
  // No «ביטול» after it: a new sale waits 30 days at the regular price.
  const askEnd = () => ask({ title: t("end_ask"), body: sale.percent ? t("end_ask_body_percent") : t("end_ask_body", { regular }), confirm: t("end"), run: end });
  return (
    <div className="space-y-2" data-testid="product-sale-running">
      <p className="text-sm text-text">
        {sale.percent ? t("running_percent", { percent: sale.percent, date: until }) : t("running", { price: formatAgorot(sale.price_agorot) ?? "", regular, date: until })}
      </p>
      <Button type="button" variant="outlined" size="sm" busy={busy} onClick={askEnd} data-testid="product-sale-end">{t("end")}</Button>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {question}
    </div>
  );
}

/** @param {{ productId: string, product: any, margin: import("@/components/dashboard/DiscountLeft").Margin, onSaved: (product: any) => void, onClose: () => void, onBusy: (busy: boolean) => void }} props */
export function SaleForm({ productId, product, margin, onSaved, onClose, onBusy }) {
  const t = useTranslations("settings.products.sale");
  const tPercent = useTranslations("settings.products.multi_buy");
  const tCommon = useTranslations("common");
  const today = useIsraelToday();
  const [price, setPrice] = useState("");
  const [picked, setPicked] = useState("");
  const { busy, error, setError, send } = useDiscountRequest(onSaved);
  useEffect(() => onBusy(busy), [busy, onBusy]);
  const lastDay = picked || addDays(today, DEFAULT_DAYS);
  const percent = wholeIn(price, PERCENT);
  const endsAt = israelWallClockToIso(`${lastDay}T23:59`);
  const save = () => {
    const agorot = agorotFromInput(price, MAX_SHEKELS);
    if (margin.sizes ? percent === null : agorot === null || !(agorot >= 1)) return setError(t(margin.sizes ? "percent_invalid" : "price_invalid"));
    const body = { ...(margin.sizes ? { percent } : { price_agorot: agorot }), ends_at: endsAt };
    return send(() => api.put(`/producers/me/products/${productId}/sale`, body), t("save_failed"));
  };
  return (
    <div className="space-y-2" data-testid="product-sale-form">
      <Input size="sm" inputMode={margin.sizes ? "numeric" : "decimal"} label={margin.sizes ? tPercent("percent_off") : t("price_label")} required startAdornment={margin.sizes ? undefined : MARKET.currencySymbol} value={price} helperText={t(margin.sizes ? "percent_helper" : "helper")}
        onChange={(e) => { setPrice(e.target.value); setError(""); }} data-testid="product-sale-price-input"
        // Enter saves the sale, not the product form around it.
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          save();
        }} />
      <DateField label={t("until_label")} value={lastDay} onChange={(day) => { setPicked(day); setError(""); }} required
        min={today} max={addDays(today, LAST_DAY_AHEAD)} testId="product-sale-until" />
      {margin.sizes
        ? <SizesAfter margin={margin} percent={percent ?? 0} priceAfter={salePriceAfter} />
        : <DiscountLeft margin={margin} after={agorotFromInput(price, MAX_SHEKELS)} />}
      <ProductPreview testId="discount-preview" product={margin.sizes ? withSizesSale(product, percent, endsAt) : withSale(product, agorotFromInput(price, MAX_SHEKELS), endsAt)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outlined" size="sm" busy={busy} onClick={save} data-testid="product-sale-save">{t("save")}</Button>
        <Button type="button" variant="text" size="sm" busy={busy} onClick={onClose} data-testid="product-sale-cancel">{tCommon("undo")}</Button>
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
