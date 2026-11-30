// @ts-check
"use client";

/**
 * Module:   OrderHistory
 * Purpose:  «היסטוריית ההזמנה» — a closed disclosure at the foot of the order
 *           card; opening it reads who moved the order and when.
 * Touches:  GET /producers/me/product-orders/{id}/history (on first open only).
 * Does NOT: edit anything, or name a buyer or an admin (the server sends a
 *           first name only for the business's own people).
 * Related:  backend/app/services/product_order_history.py, OrderCard.jsx
 * History:  MEH-4033 (creation; Shopify order timeline)
 */

import { useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import InlineMessage from "@/components/ui/InlineMessage";
import ShowMore from "@/components/ui/ShowMore";
import { isolate } from "@/lib/bidi";
import { dayLabel, hhmm, loadOrderHistory } from "@/lib/product-orders";

/** @param {any} event @param {(key: string) => string} t */
function who(event, t) {
  if (event.actor === "business") return event.actor_name || t("who_business");
  return t(`who_${event.actor}`);
}

/** @param {{ events: any[] }} props */
function HistoryRows({ events }) {
  const t = useTranslations("dashboard.producer.orders.history");
  const tStatus = useTranslations("dashboard.producer.orders.status");
  const locale = useLocale();
  if (events.length === 0) {
    return <p className="text-sm text-fg-muted" data-testid="order-history-empty">{t("empty")}</p>;
  }
  return (
    <ol className="text-sm text-fg-muted space-y-0.5" data-testid="order-history-rows">
      {events.map((event, index) => (
        <li key={`${event.at}-${index}`}>
          {t("row", {
            status: event.to_status === "pending" ? t("created") : tStatus(event.to_status),
            who: who(event, t),
            when: isolate(`${dayLabel(event.at, locale)} ${hhmm(event.at)}`),
          })}
        </li>
      ))}
    </ol>
  );
}

/** @param {{ orderId: string }} props */
export default function OrderHistory({ orderId }) {
  const t = useTranslations("dashboard.producer.orders.history");
  const tA11y = useTranslations("a11y");
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(/** @type {{ events?: any[], failed?: boolean }} */ ({}));
  const inFlight = useRef(false);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next || state.events || inFlight.current) return;
    inFlight.current = true;
    setState({});
    loadOrderHistory(orderId)
      .then((events) => setState({ events }))
      .catch(() => setState({ failed: true }))
      .finally(() => {
        inFlight.current = false;
      });
  };

  return (
    <div data-testid="order-history">
      <ShowMore size="inline" label={t("title")} expanded={open} onClick={toggle} aria-controls={panelId} />
      <div id={panelId} className="pt-1" hidden={!open}>
        {open && state.failed && <InlineMessage>{t("failed")}</InlineMessage>}
        {open && !state.failed && !state.events && (
          <InlineMessage tone="info">{tA11y("loading")}</InlineMessage>
        )}
        {open && state.events && <HistoryRows events={state.events} />}
      </div>
    </div>
  );
}
