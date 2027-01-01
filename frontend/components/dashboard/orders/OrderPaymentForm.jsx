// @ts-check
"use client";

/**
 * Module:   OrderPaymentForm
 * Purpose:  MEH-3962 — the small form under «הוספת תשלום» on an order card:
 *           amount (the balance by default), how it was paid, and the day.
 * Touches:  Nothing itself: `onSave` makes the call (OrderPayments.jsx).
 * Does NOT: list the payments or delete one (OrderPayments.jsx).
 * Related:  lib/order-payments.js, components/ui/PillChoice.jsx
 * History:  MEH-3962 (creation, 09/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import Input from "@/components/ui/Input";
import DateField from "@/components/ui/DateField";
import PillChoice from "@/components/ui/PillChoice";
import { PAYMENT_ICONS, iconOptions } from "@/lib/choice-icons";
import { PAYMENT_METHODS } from "@/lib/order-payments";
import { agorotFromInput } from "@/lib/product-orders";
import { agorotToShekels } from "@/lib/money";
import useIsraelToday from "@/lib/use-israel-today";
import { useMissingFields } from "@/lib/use-missing-fields";
import { MARKET } from "@/lib/site-region";

/**
 * @param {{
 *   orderId: string,
 *   left: number,
 *   busy: boolean,
 *   onSave: (payment: { amount_agorot: number, method: string, paid_on?: string }) => void,
 *   onCancel: () => void,
 * }} props
 */
export default function OrderPaymentForm({ orderId, left, busy, onSave, onCancel }) {
  const t = useTranslations("dashboard.producer.orders.payments");
  const tMethods = useTranslations("dashboard.producer.payment_info.methods");
  const tOrders = useTranslations("dashboard.producer.orders");
  const today = useIsraelToday();
  const [amount, setAmount] = useState(left > 0 ? String(agorotToShekels(left)) : "");
  const [method, setMethod] = useState("bit");
  const [day, setDay] = useState(today);
  const agorot = agorotFromInput(amount);
  const valid = agorot !== null && !Number.isNaN(agorot) && agorot > 0;
  const missing = useMissingFields([{ id: `pay-amount-${orderId}`, problem: !valid && t("amount_invalid") }]);

  const save = () => {
    if (missing.stop()) return;
    // An untouched day is left to the server (Israel today), so a device
    // clock a little ahead at midnight cannot make the save fail.
    onSave({ amount_agorot: agorot, method, ...(day && day !== today ? { paid_on: day } : {}) });
  };

  const options = iconOptions(PAYMENT_METHODS, PAYMENT_ICONS, (value) => tMethods(value));
  return (
    <div className="space-y-3 rounded-lg border border-border p-3" data-testid="order-payment-form">
      <Input
        id={`pay-amount-${orderId}`}
        label={t("amount")}
        startAdornment={MARKET.currencySymbol}
        inputMode="decimal"
        value={amount}
        error={missing.of(`pay-amount-${orderId}`)}
        onChange={(event) => setAmount(event.target.value)}
        data-testid="order-payment-amount"
      />
      <PillChoice layout="tiles" label={t("method")} value={method} options={options} onChange={setMethod} testId="order-payment-method" />
      <DateField
        size="md"
        id={`pay-day-${orderId}`}
        label={t("date")}
        value={day}
        max={today}
        onChange={setDay}
        testId="order-payment-day"
      />
      <ActionRow>
        <Button size="sm" loading={busy} onClick={save} data-testid="order-payment-save">
          {t("save")}
        </Button>
        <Button variant="outlined" size="sm" onClick={onCancel} disabled={busy}>
          {tOrders("staff_leave_cancel")}
        </Button>
      </ActionRow>
    </div>
  );
}
