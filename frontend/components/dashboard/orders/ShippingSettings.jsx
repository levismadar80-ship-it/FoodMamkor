// @ts-check
"use client";

/**
 * Module:   ShippingSettings
 * Purpose:  «משלוח לכל הארץ» in the owner's order settings: the switch, what a
 *           parcel costs, from what total it is free, and about how many
 *           business days it takes to arrive. The products that can travel
 *           are marked in the products card (OrderProductsCard).
 * Touches:  nothing itself: the card saves it with the rest of the settings
 *           (PUT /producers/me/order-settings).
 * Does NOT: send anything or call a courier: the business sends the parcel
 *           her own way (MEH-4293 stage 0, no paid courier API).
 * Related:  backend/app/schemas/product_orders.py (the same rules: a fee is
 *           required while shipping is on, 0 is free).
 * History:  MEH-4293 (creation); Refs MEH-4467 (starts from the nationwide
 *           terms on the business page, and says when the two differ).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { shippingFromPage, shippingGap } from "@/lib/order-delivery-terms";
import { agorotFromInput, shekelsText } from "@/lib/product-orders";
import { PageDeliveryLink, SwitchRow } from "./OrderSettingsFields";

// The server's 1..14 (SHIPPING_TRANSIT_DAYS_MAX); empty = not said.
const TRANSIT_CHOICES = [1, 2, 3, 4, 5, 7, 10, 14];

/** Settings → the form's shipping fields (shekel strings, as the minimum). */
export function shippingForm(settings) {
  const shekels = (agorot) => ((agorot ?? null) === null ? "" : shekelsText(agorot));
  return {
    shipping_enabled: Boolean(settings.shipping_enabled),
    shippingFee: shekels(settings.shipping_fee_agorot),
    shippingFreeAbove: shekels(settings.shipping_free_above_agorot),
    shipping_transit_days: settings.shipping_transit_days ?? null,
  };
}

/**
 * The form → the shipping part of the PUT body, or a message key.
 * @returns {{ body?: Record<string, unknown>, problem?: string }}
 */
export function shippingBody(form) {
  const fee = agorotFromInput(form.shippingFee);
  const freeAbove = agorotFromInput(form.shippingFreeAbove);
  if (Number.isNaN(fee) || Number.isNaN(freeAbove) || freeAbove === 0) return { problem: "bad_amount" };
  if (form.shipping_enabled && fee === null) return { problem: "shipping_fee_required" };
  return {
    body: {
      shipping_enabled: Boolean(form.shipping_enabled),
      shipping_fee_agorot: fee,
      shipping_free_above_agorot: freeAbove,
      shipping_transit_days: form.shipping_transit_days ?? null,
    },
  };
}

/**
 * @param {{ form: any, set: (key: string, value: any) => void,
 *   page?: ReturnType<typeof import("@/lib/order-delivery-terms").pageDelivery> }} props
 *   page: what the business page says about nationwide delivery.
 */
export default function ShippingSettings({ form, set, page = null }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const uid = useId();
  const gap = shippingGap(form, page);
  const toggle = (/** @type {boolean} */ on) => {
    set("shipping_enabled", on);
    if (on) Object.entries(shippingFromPage(form, page, TRANSIT_CHOICES)).forEach(([key, value]) => set(key, value));
  };
  return (
    <>
      <SwitchRow id="orders-shipping" label={t("shipping")} checked={Boolean(form.shipping_enabled)}
        onChange={toggle}
        state={t(form.shipping_enabled ? "state_shipping_on" : "state_shipping_off")} />
      {form.shipping_enabled ? (
        <div className="space-y-2" data-testid="orders-shipping-panel">
          <p className="text-xs text-fg-muted">{t("shipping_hint")}</p>
          <Input id={`${uid}fee`} label={t("shipping_fee")} inputMode="decimal" dir="ltr" required
            name="shipping_fee" autoComplete="off" placeholder="30"
            value={form.shippingFee} onChange={(e) => set("shippingFee", e.target.value)} data-testid="orders-shipping-fee" />
          <Input id={`${uid}free`} label={t("shipping_free_above")} inputMode="decimal" dir="ltr"
            name="shipping_free_above" autoComplete="off" placeholder="250"
            value={form.shippingFreeAbove} onChange={(e) => set("shippingFreeAbove", e.target.value)} data-testid="orders-shipping-free" />
          <Select id={`${uid}days`} label={t("shipping_transit")} value={form.shipping_transit_days ?? ""}
            onChange={(e) => set("shipping_transit_days", e.target.value === "" ? null : Number(e.target.value))} data-testid="orders-shipping-days">
            <option value="">{t("shipping_transit_unsaid")}</option>
            {TRANSIT_CHOICES.map((days) => (
              <option key={days} value={days}>{t("shipping_transit_days", { days })}</option>
            ))}
          </Select>
          {gap ? (
            <p className="text-sm text-text" data-testid="orders-shipping-gap">
              {t(`shipping_gap.${gap.key}`, "page" in gap ? { page: gap.page, here: gap.here } : {})} <PageDeliveryLink />
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
