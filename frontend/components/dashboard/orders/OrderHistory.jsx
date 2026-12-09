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
 * History:  MEH-4033 (creation; Shopify order timeline); MEH-4034 (rows drawn
 *           on ui/Timeline, 04/12/2026); MEH-4518 (the card's footer can
 *           hold it open: `open` given → no own toggle, read on first open)
 */

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import InlineMessage from "@/components/ui/InlineMessage";
import ShowMore from "@/components/ui/ShowMore";
import Timeline, { TimelineStep } from "@/components/ui/Timeline";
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
  // MEH-4034: one step per change on the shared timeline line, the status as
  // the step's title and who / when under it (Shopify's order timeline).
  return (
    <Timeline className="pt-2 text-sm" testId="order-history-rows">
      {events.map((event, index) => (
        <TimelineStep
          key={`${event.at}-${index}`}
          title={event.to_status === "pending" ? t("created") : tStatus(event.to_status)}
        >
          <p className="text-xs text-fg-muted" data-testid="order-history-meta">
            {t("meta", { who: who(event, t), when: isolate(`${dayLabel(event.at, locale)} ${hhmm(event.at)}`) })}
          </p>
        </TimelineStep>
      ))}
    </Timeline>
  );
}

/**
 * @param {{ orderId: string, open?: boolean, panelId?: string }} props
 * `open` given: the caller owns the toggle (the order card's footer).
 */
export default function OrderHistory({ orderId, open: openProp, panelId: panelIdProp }) {
  const t = useTranslations("dashboard.producer.orders.history");
  const tA11y = useTranslations("a11y");
  const ownId = useId();
  const panelId = panelIdProp ?? ownId;
  const [ownOpen, setOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : ownOpen;
  const [state, setState] = useState(/** @type {{ events?: any[], failed?: boolean }} */ ({}));
  const inFlight = useRef(false);

  const load = () => {
    if (state.events || inFlight.current) return;
    inFlight.current = true;
    setState({});
    loadOrderHistory(orderId)
      .then((events) => setState({ events }))
      .catch(() => setState({ failed: true }))
      .finally(() => {
        inFlight.current = false;
      });
  };
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) load();
  };
  // Controlled: read on the first open, as the own toggle does.
  const onOpen = useEffectEvent(load);
  useEffect(() => {
    if (controlled && open) onOpen();
  }, [controlled, open]);

  return (
    <div data-testid={controlled ? "order-history-panel" : "order-history"}>
      {!controlled && <ShowMore size="inline" label={t("title")} expanded={open} onClick={toggle} aria-controls={panelId} />}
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
