// @ts-check
"use client";

/**
 * Module:   OrderCustomerMessagesCard
 * Purpose:  «מה הלקוחות מקבלים» in the «הזמנות» tab: a closed card that, when
 *           opened, lists each message a customer gets about an order (when it
 *           goes, on which channel); each line opens its exact text for a
 *           sample order.
 * Touches:  GET /producers/me/product-orders/customer-messages (first open only).
 * Does NOT: send or edit a message, and holds no message text of its own: the
 *           server renders it from the bodies it sends
 *           (backend/app/services/product_order_customer_messages.py).
 * Related:  OrderCustomersCard.jsx (the card above it), lib/order-customers.js
 * History:  MEH-4034 (creation; Shopify «customer notifications» preview)
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import InlineMessage from "@/components/ui/InlineMessage";
import ShowMore from "@/components/ui/ShowMore";
import { loadCustomerMessages } from "@/lib/order-customers";

/** One message: its «when · channel» line opens its text. */
/** @param {{ message: import("@/lib/order-customers").CustomerMessage }} props */
function MessageRow({ message }) {
  const t = useTranslations("dashboard.producer.orders.customer_messages");
  const textId = useId();
  const [open, setOpen] = useState(false);
  return (
    <li data-testid="customer-messages-row">
      <ShowMore size="inline" label={t(`rows.${message.kind}`)} expanded={open} onClick={() => setOpen(!open)} aria-controls={textId} />
      <p
        id={textId}
        hidden={!open}
        className="mt-1 whitespace-pre-line break-words rounded-md bg-surface-muted p-3 text-sm text-fg-muted"
      >
        {message.text}
      </p>
    </li>
  );
}

/** @param {{ messages: import("@/lib/order-customers").CustomerMessage[] }} props */
function MessageRows({ messages }) {
  return (
    <ul className="space-y-2" data-testid="customer-messages-rows">
      {messages.map((m) => (
        <MessageRow key={m.kind} message={m} />
      ))}
    </ul>
  );
}

export default function OrderCustomerMessagesCard() {
  const t = useTranslations("dashboard.producer.orders.customer_messages");
  const tA11y = useTranslations("a11y");
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(
    /** @type {{ messages?: import("@/lib/order-customers").CustomerMessage[], failed?: boolean }} */ ({}),
  );
  const inFlight = useRef(false);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next || state.messages || inFlight.current) return;
    inFlight.current = true;
    setState({});
    loadCustomerMessages()
      .then((messages) => setState({ messages }))
      .catch(() => setState({ failed: true }))
      .finally(() => {
        inFlight.current = false;
      });
  };

  return (
    <section className="rounded-lg border border-border bg-surface p-4" data-testid="customer-messages">
      <ShowMore size="inline" label={t("title")} expanded={open} onClick={toggle} aria-controls={panelId} />
      <div id={panelId} className="pt-2 space-y-3" hidden={!open}>
        {open && <p className="text-sm text-fg-muted">{t("intro")}</p>}
        {open && state.failed && <InlineMessage>{t("failed")}</InlineMessage>}
        {open && !state.failed && !state.messages && (
          <InlineMessage tone="info">{tA11y("loading")}</InlineMessage>
        )}
        {open && state.messages && <MessageRows messages={state.messages} />}
      </div>
    </section>
  );
}
