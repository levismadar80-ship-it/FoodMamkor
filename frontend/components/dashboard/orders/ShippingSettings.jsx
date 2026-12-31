// @ts-check
"use client";

/**
 * Module:   ShippingSettings
 * Purpose:  A parcel by post or courier, beside the business's own delivery in
 *           «משלוחים ואיסוף» of the shop editor: one box to tick. With
 *           nationwide delivery above it, its price is the one written there;
 *           a price of its own is asked only when there is none above.
 *           The products that can travel are marked in the products card
 *           (OrderProductsCard).
 * Touches:  nothing itself: DeliveryCard saves it with the rest of the card
 *           (use-order-side.js, PUT /producers/me/order-settings).
 * Does NOT: send anything or call a courier: the business sends the parcel
 *           its own way (MEH-4293 stage 0, no paid courier API).
 * Related:  lib/order-delivery-terms.js (the rules) ·
 *           backend/app/schemas/product_orders.py (a fee is required while
 *           shipping is on, 0 is free).
 * History:  MEH-4293 (creation, in the order settings); Refs MEH-4467 (moved
 *           here: Sapir 25/12, delivery is marked in one place).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { pageTransit, shippingGap } from "@/lib/order-delivery-terms";
import { sumDigits } from "@/lib/utils";
import { MARKET } from "@/lib/site-region";
import RequiredNote from "@/components/ui/RequiredNote";
import { uiNames } from "@/components/ui/UiNames";

// Within the server's 1..14 (SHIPPING_TRANSIT_DAYS_MAX); empty = not said.
const TRANSIT_CHOICES = [1, 2, 3, 4, 5, 7, 10, 14];

/**
 * @param {{ form: any, set: (patch: Record<string, any>) => void, shared: boolean,
 *   page: import("@/lib/order-delivery-terms").PageTerms }} props
 *   shared: the parcel takes the nationwide price written above.
 */
export default function ShippingSettings({ form, set, shared, page }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const uid = useId();
  const gap = shared ? null : shippingGap(form, page);
  return (
    <div className="space-y-3 border-t border-border pt-3" data-testid="delivery-parcel">
      <Checkbox className="flex items-center gap-2 text-sm" checked={form.shipping_enabled}
        onChange={(e) => set({ shipping_enabled: e.target.checked })} data-testid="orders-shipping">
        {t(page.nationwide ? "shipping_also" : "shipping")}
      </Checkbox>
      {form.shipping_enabled ? (
        <div className="max-w-md space-y-3 ps-7" data-testid="orders-shipping-panel">
          {shared ? <p className="text-xs text-fg-muted" data-testid="orders-shipping-shared">{t("shipping_shared")}</p> : null}
          {gap ? (
            <div className="space-y-2" data-testid="orders-shipping-gap">
              <p className="text-sm text-text">{t(`shipping_gap.${gap.key}`, "page" in gap ? { page: sumDigits(gap.page), here: sumDigits(gap.here) } : {})}</p>
              <Button size="sm" variant="outlined" onClick={() => set({ onePrice: true })} data-testid="orders-shipping-one-price">
                {t("shipping_one_price")}
              </Button>
            </div>
          ) : null}
          {shared ? null : (
            <>
              <RequiredNote />
              <Input id={`${uid}fee`} label={t("shipping_fee")} startAdornment={MARKET.currencySymbol} inputMode="decimal" dir="ltr" required
                name="shipping_fee" autoComplete="off" placeholder="30"
                value={form.shippingFee} onChange={(e) => set({ shippingFee: e.target.value })} data-testid="orders-shipping-fee" />
              <Input id={`${uid}free`} label={t("shipping_free_above")} startAdornment={MARKET.currencySymbol} inputMode="decimal" dir="ltr"
                name="shipping_free_above" autoComplete="off" placeholder="250"
                value={form.shippingFreeAbove} onChange={(e) => set({ shippingFreeAbove: e.target.value })} data-testid="orders-shipping-free" />
            </>
          )}
          {shared && pageTransit(page) !== null ? null : (
            <Select id={`${uid}days`} label={t("shipping_transit")} value={form.shipping_transit_days ?? ""}
              onChange={(e) => set({ shipping_transit_days: e.target.value === "" ? null : Number(e.target.value) })} data-testid="orders-shipping-days">
              <option value="">{t("shipping_transit_unsaid")}</option>
              {[...new Set([...TRANSIT_CHOICES, form.shipping_transit_days].filter(Boolean))].sort((a, b) => a - b).map((days) => (
                <option key={days} value={days}>{t("shipping_transit_days", { days })}</option>
              ))}
            </Select>
          )}
          <p className="text-xs text-fg-muted">{uiNames(t("shipping_hint"))}</p>
        </div>
      ) : null}
    </div>
  );
}
