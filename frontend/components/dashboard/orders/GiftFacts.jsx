// @ts-check
"use client";

/**
 * Module:   GiftFacts
 * Purpose:  MEH-4876: what a business must know about an order sent as a gift:
 *           whom to deliver it to, the greeting, who ordered and pays, and not
 *           to collect money at the door. Draws nothing for an ordinary order.
 * Does NOT: hold the recipient's call button: the day sheet's row has it.
 * Related:  OrderCard.jsx, OrderDayRow.jsx (its header already names the
 *           recipient, `named`), lib/order-gift.js
 * History:  MEH-4876 (creation)
 */

import { useTranslations } from "next-intl";

import { isolate } from "@/lib/bidi";
import { giftPhoneText } from "@/lib/order-gift";
import { localPhone } from "@/lib/product-orders";

/** @param {{ order: any, named?: boolean }} props */
export default function GiftFacts({ order, named = false }) {
  const t = useTranslations("order_status.gift");
  const gift = order.gift;
  if (!gift) return null;
  return (
    <div className="space-y-1 text-sm text-text" data-testid="order-gift">
      <p className="font-semibold">
        {named ? t("driver") : t("deliver_to", { name: isolate(gift.recipient_name), phone: isolate(giftPhoneText(gift.recipient_phone)) })}
      </p>
      {gift.message && <p className="[overflow-wrap:anywhere]" data-testid="order-gift-message">{t("message", { message: isolate(gift.message) })}</p>}
      <p>{t("payer", { name: isolate(order.customer_name), phone: isolate(localPhone(order.customer_phone)) })}</p>
      {!named && <p className="font-semibold">{t("do_not_collect")}</p>}
    </div>
  );
}
