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
 *           on ui/Timeline, 04/12/2026); MEH-4518 (the toggle moved to the
 *           card's footer bar: this renders the panel, read on first open)
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import ListLoadError from "@/components/ui/ListLoadError";
import Timeline, { TimelineStep } from "@/components/ui/Timeline";
import { isolate } from "@/lib/bidi";
import { dayLabel, hhmm, loadOrderHistory } from "@/lib/product-orders";
import { statusWord } from "@/lib/parcel";
import { SkeletonRows } from "@/components/Skeleton";

/** @param {any} event @param {(key: string) => string} t */
function who(event, t) {
  if (event.actor === "business") return event.actor_name || t("who_business");
  return t(`who_${event.actor}`);
}

/** A change of the products keeps the status, so the step is named for what it is.
 * @param {any} event @param {(key: string) => string} t @param {(status: string) => string} tStatus */
function stepTitle(event, t, tStatus) {
  if (event.moved) return t("moved");
  if (event.edit_note) return t(event.late ? "late" : "edited");
  return event.to_status === "pending" ? t("created") : tStatus(event.to_status);
}

/** @param {{ events: any[], parcel: boolean }} props */
function HistoryRows({ events, parcel }) {
  const t = useTranslations("dashboard.producer.orders.history");
  const tStatus = useTranslations("dashboard.producer.orders.status");
  const word = (/** @type {string} */ status) => tStatus(statusWord({ status, fulfilment: parcel ? "shipping" : null }));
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
          title={stepTitle(event, t, word)}
        >
          {event.edit_note && <p data-testid="order-history-edit">{isolate(event.edit_note)}</p>}
          <p className="text-xs text-fg-muted" data-testid="order-history-meta">
            {t("meta", { who: who(event, t), when: isolate(`${dayLabel(event.at, locale)}, ${hhmm(event.at)}`) })}
          </p>
        </TimelineStep>
      ))}
    </Timeline>
  );
}

/**
 * @param {{ orderId: string, open: boolean, panelId: string, parcel?: boolean }} props The
 *   toggle is the caller's (the order card's footer bar), and its
 *   aria-controls names `panelId`.
 */
export default function OrderHistory({ orderId, open, panelId, parcel = false }) {
  const t = useTranslations("dashboard.producer.orders.history");
  const tA11y = useTranslations("a11y");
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
  // Read on the first open; a failed read is tried again on the next one.
  const onOpen = useEffectEvent(load);
  useEffect(() => {
    if (open) onOpen();
  }, [open]);

  return (
    <div data-testid="order-history-panel">
      <div id={panelId} className="pt-1" hidden={!open}>
        {open && state.failed && <ListLoadError inline message={t("failed")} onRetry={load} testId="order-history-load-error" />}
        {open && !state.failed && !state.events && (
          <SkeletonRows count={2} lines={2} rowClassName="py-1" className="" label={tA11y("loading")} />
        )}
        {open && state.events && <HistoryRows events={state.events} parcel={parcel} />}
      </div>
    </div>
  );
}
