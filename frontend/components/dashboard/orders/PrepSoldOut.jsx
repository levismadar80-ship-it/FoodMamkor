// @ts-check
"use client";

/**
 * Module:   PrepSoldOut
 * Purpose:  «נגמר» on a product row of «מה להכין» (MEH-4296): after one
 *           confirming tap, the product comes off every open order of that
 *           day (the total goes down) and an order that held only it is
 *           closed with the usual message. The result says what changed, and
 *           for the orders she had already confirmed it offers a WhatsApp
 *           text to each customer, since no message template covers a line
 *           taken off an order.
 * Touches:  POST /producers/me/product-orders/sold-out (lib/product-orders.js).
 * Does NOT: decide which orders change — the server does, on the Israel day
 *           (services/product_order_sold_out.py); send the WhatsApp itself.
 * Related:  OrderPrepList.jsx (the rows), OrderQuickReplies.jsx (the same wa.me form)
 * History:  MEH-4296 (creation, 16/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { WhatsappLogo } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Link from "@/components/ui/Link";
import { getWhatsAppHref } from "@/lib/utils";
import { replyName } from "@/lib/order-reminder";
import { shekelsText, soldOutForDay, toPayAgorot } from "@/lib/product-orders";

/** @param {{ order: any, product: string }} props */
function TellCustomer({ order, product }) {
  const t = useTranslations("dashboard.producer.orders.sold_out");
  if (!order.customer_phone) return null;
  const text = t("tell_text", { name: replyName(order.customer_name), product, total: shekelsText(toPayAgorot(order)) });
  return (
    <li>
      <Link
        href={getWhatsAppHref(order.customer_phone, text)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 min-h-touch text-sm font-medium no-underline"
        data-testid="sold-out-tell"
      >
        <WhatsappLogo size={16} aria-hidden="true" />
        {t("tell_link", { name: order.customer_name })}
      </Link>
    </li>
  );
}

/** @param {{ result: any, name: string, onClose: () => void }} props */
function SoldOutResult({ result, name, onClose }) {
  const t = useTranslations("dashboard.producer.orders.sold_out");
  const tDash = useTranslations("dashboard.producer");
  const nothing = result.changed.length + result.closed.length + result.skipped === 0;
  // A waiting order is told when she confirms it; a confirmed one needs her word now.
  const tell = result.changed.filter((/** @type {any} */ o) => o.status !== "pending");
  return (
    <div className="space-y-2 text-sm" role="status" data-testid="sold-out-result">
      {nothing && <p>{t("none", { name })}</p>}
      {result.changed.length > 0 && <p>{t("changed", { count: result.changed.length, name })}</p>}
      {result.closed.length > 0 && <p>{t("closed", { count: result.closed.length, name })}</p>}
      {result.skipped > 0 && <p>{t("skipped", { count: result.skipped })}</p>}
      {result.marked && <p className="text-fg-muted">{t("marked", { name })}</p>}
      {tell.length > 0 && (
        <>
          <p className="font-semibold">{t("tell_title")}</p>
          <ul>{tell.map((/** @type {any} */ o) => <TellCustomer key={o.id} order={o} product={name} />)}</ul>
        </>
      )}
      <Button type="button" variant="outlined" size="sm" onClick={onClose} data-testid="sold-out-close">{tDash("whats_new.card_close")}</Button>
    </div>
  );
}

/**
 * @param {{ productId: string, name: string, day: string, dayName: string, onChanged?: (order: any) => void }} props
 */
export default function PrepSoldOut({ productId, name, day, dayName, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.sold_out");
  const tOrders = useTranslations("dashboard.producer.orders");
  const [stage, setStage] = useState(/** @type {"idle" | "ask" | "busy"} */ ("idle"));
  const [result, setResult] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(false);

  async function run() {
    setStage("busy");
    setFailed(false);
    try {
      const answer = await soldOutForDay(productId, day);
      [...answer.changed, ...answer.closed].forEach((/** @type {any} */ o) => onChanged?.(o));
      setResult(answer);
      setStage("idle");
    } catch {
      setFailed(true);
      setStage("ask");
    }
  }

  if (result) return <SoldOutResult result={result} name={name} onClose={() => setResult(null)} />;
  if (stage === "idle") {
    return (
      <Button type="button" variant="outlined" size="sm" onClick={() => setStage("ask")} aria-label={t("button_label", { name })} data-testid="sold-out-open">
        {t("button")}
      </Button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-md border border-border p-3 text-sm" data-testid="sold-out-ask">
      <p>{t("confirm", { name, day: dayName })}</p>
      {failed && <InlineMessage tone="error">{tOrders("actions.failed")}</InlineMessage>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={run} disabled={stage === "busy"} data-testid="sold-out-yes">{t("yes")}</Button>
        <Button type="button" variant="outlined" size="sm" onClick={() => setStage("idle")} disabled={stage === "busy"} data-testid="sold-out-no">{tOrders("staff_leave_cancel")}</Button>
      </div>
    </div>
  );
}
