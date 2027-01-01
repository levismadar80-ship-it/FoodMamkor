// @ts-check
"use client";

/**
 * Module:   OrdersBulkSelect
 * Purpose:  «בחירת כמה הזמנות» in «מחכות לטיפול» and in the «מאושרות» list
 *           (MEH-4296): tick several orders, then «לאשר» or «מוכנה לאיסוף»
 *           for all of them at once. While it is on, each order is a short
 *           row (name, time, total) with a box; the full cards come back
 *           when she taps «סיום». The bulk bar of Shopify's order list.
 * Touches:  POST /producers/me/product-orders/bulk, through
 *           lib/product-orders.js `actMany`.
 * Does NOT: decide which move an order may take (the server does, order by
 *           order, with the same messages as each card's own button). A row
 *           the move is never open to here (BULK_MOVES.fits) is not offered;
 *           one the server still refuses stays ticked and is counted.
 * Related:  OrdersWaiting.jsx, OrdersBoard.jsx, ProductsBulkBar.jsx (the products card's bar),
 *           backend/app/routers/product_order_business.py (bulk_action)
 * History:  MEH-4296 (creation, 16/12/2026)
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { ListChecks } from "@phosphor-icons/react";

import { PrivateName } from "@/components/PrivateScreen";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import { detailToMessage } from "@/lib/errors";
import { isOwed } from "@/lib/order-paid";
import { leftAgorot } from "@/lib/order-payments";
import { actMany, dayLabel, handoverOf, hasNoHour, hhmm, shekelsText, toPayAgorot, totalKey } from "@/lib/product-orders";

/**
 * The list each move is for, and which orders it is open to. «לאשר» in bulk
 * sends no final price and no hour, so an estimate, a custom request and a
 * day order with no agreed hour are confirmed on their own card; «מוכנה
 * לאיסוף» is for a pickup only (MEH-4034).
 */
const BULK_MOVES = /** @type {Record<string, { action: "confirm" | "ready", label: string, fits: (o: any) => boolean }>} */ ({
  waiting: {
    action: "confirm",
    label: "actions.confirm",
    fits: (o) => o.status === "pending" && !o.has_estimate && !o.is_custom && !handoverOf(o).open,
  },
  confirmed: { action: "ready", label: "actions.ready", fits: (o) => o.status === "confirmed" && o.fulfilment === "pickup" },
});

/** The orders of a list that its move is open to. @param {string} list @param {any[]} orders */
function movableOrders(list, orders) {
  const move = BULK_MOVES[list];
  return move ? orders.filter(move.fits) : [];
}

/** One short row: the box, the name, the time, the total. @param {{ order: any, on: boolean, toggle: () => void }} props */
function BulkOrderRow({ order, on, toggle }) {
  const t = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  const key = totalKey(order);
  const hand = handoverOf(order);
  const when = hasNoHour(order) ? dayLabel(order.slot_start, locale) : `${dayLabel(order.slot_start, locale)}, ${hhmm(hand.start)}`;
  return (
    <li className="rounded-md border border-border bg-surface px-3" data-testid="orders-bulk-row">
      <PrivateName id={`bulk-${order.id}`}>{t("bulk.select_row", { name: order.customer_name })}</PrivateName>
      <Checkbox
        checked={on}
        onChange={toggle}
        className="flex w-full gap-3 py-1"
        aria-labelledby={`bulk-${order.id}`}
        data-testid={`orders-bulk-select-${order.id}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate own-direction font-medium text-text">{order.customer_name}</span>
          <span className="block text-sm text-fg-muted">{when}</span>
          {isOwed(order) && <span className="mt-1 inline-flex" data-testid="orders-bulk-unpaid"><Badge>{t("paid.unpaid")}</Badge></span>}
        </span>
        {/* MEH-4467: «לתשלום» is what is left after a logged deposit. */}
        <span className="shrink-0 font-bold text-text">{t(`card.${key}`, { total: shekelsText(key === "total" ? leftAgorot(order) : toPayAgorot(order)) })}</span>
      </Checkbox>
    </li>
  );
}

/**
 * The bar: how many are ticked, «בחירת הכל», the one move, and its result.
 * @param {{ list: string, orders: any[], selected: string[], setSelected: (ids: string[]) => void, onChanged: (order: any) => void }} props
 */
function BulkBar({ list, orders, selected, setSelected, onChanged }) {
  const t = useTranslations("dashboard.producer.orders");
  // «בחירת הכל» / «ביטול הבחירה» already exist; one key per string (messages-hygiene).
  const tPay = useTranslations("dashboard.producer.payment_info");
  const tOrganize = useTranslations("settings.products.organize");
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string, moved?: number, skipped?: number }} */ ({}));
  const move = BULK_MOVES[list];
  const ids = orders.map((o) => String(o.id));
  const allOn = ids.length > 0 && ids.every((id) => selected.includes(id));
  const none = selected.length === 0;
  // A result line speaks of the last press only: a new tick clears it.
  const pick = (/** @type {string[]} */ ids) => {
    setState({});
    setSelected(ids);
  };

  const run = async () => {
    if (none || state.busy) return;
    setState({ busy: true });
    try {
      const { orders: moved, skipped } = await actMany(move.action, selected);
      for (const order of moved) onChanged(order);
      // What did not move stays ticked, so the line below points at it.
      const movedIds = new Set(moved.map((o) => String(o.id)));
      setSelected(selected.filter((id) => !movedIds.has(id)));
      setState({ moved: moved.length, skipped });
    } catch (err) {
      setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("actions.failed") });
    }
  };

  return (
    <div className="rounded-md border border-border bg-background p-3 space-y-2" data-testid="orders-bulk-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text" aria-live="polite" data-testid="orders-bulk-count">{t("bulk.selected", { n: selected.length })}</p>
        <Button size="sm" variant="text" onClick={() => pick(allOn ? [] : ids)} data-testid="orders-bulk-select-all">
          {allOn ? tOrganize("clear_selection") : tPay("select_all")}
        </Button>
      </div>
      <Button size="sm" busy={Boolean(state.busy)} disabled={none} onClick={run} data-testid={`orders-bulk-${move.action}`}>
        {t(move.label)}
      </Button>
      {state.error && <InlineMessage tone="error">{state.error}</InlineMessage>}
      {Boolean(state.moved) && (
        <p className="text-sm text-fg-muted" role="status" data-testid="orders-bulk-moved">{t(`bulk.moved_${move.action}`, { n: state.moved ?? 0 })}</p>
      )}
      {Boolean(state.skipped) && (
        <InlineMessage tone="info" data-testid="orders-bulk-skipped">{t("bulk.skipped", { n: state.skipped ?? 0 })}</InlineMessage>
      )}
    </div>
  );
}

/**
 * The switch «בחירת כמה הזמנות» / «סיום». Shown only on a list with a move,
 * and only when at least two of its orders can take it.
 * @param {{ list: string, orders: any[], on: boolean, setOn: (on: boolean) => void }} props
 */
function BulkSwitch({ list, orders, on, setOn }) {
  const t = useTranslations("dashboard.producer.orders");
  const tOrganize = useTranslations("settings.products.organize");
  if (!on && movableOrders(list, orders).length < 2) return null;
  // «סיום» is words alone; only the way in has an icon (docs/DESIGN.md «Icons»)
  const look = { size: "sm", onClick: () => setOn(!on), "data-testid": "orders-bulk-mode" };
  return on ? (
    <Button {...look} variant="primary">{tOrganize("done_cta")}</Button>
  ) : (
    <Button {...look} variant="text" leadingIcon={<ListChecks size={18} aria-hidden="true" />}>{t("bulk.select_many")}</Button>
  );
}

/**
 * The open list as ticked rows plus the bar.
 * @param {{ list: string, orders: any[], others: number, onChanged: (order: any) => void }} props
 */
function BulkRows({ list, orders, others, onChanged }) {
  const t = useTranslations("dashboard.producer.orders");
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const rows = movableOrders(list, orders);
  const rest = orders.length + others - rows.length;
  // A ticked order that moved list (or left) is no longer sent.
  const shownIds = new Set(rows.map((o) => String(o.id)));
  const selectedShown = selected.filter((id) => shownIds.has(id));
  const toggle = (/** @type {string} */ id) =>
    setSelected((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  return (
    <div className="space-y-3" data-testid="orders-bulk">
      <BulkBar list={list} orders={rows} selected={selectedShown} setSelected={setSelected} onChanged={onChanged} />
      {/* MEH-4467: the heading counts them all, so say where the rest went. */}
      {rows.length > 0 && rest > 0 && (
        <p className="px-3 text-sm text-fg-muted" data-testid="orders-bulk-rest">{t("bulk.left_out", { n: rest })}</p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted py-6 text-center" data-testid="orders-bulk-empty">{t("bulk.none_left")}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((order) => (
            <BulkOrderRow key={order.id} order={order} on={selectedShown.includes(String(order.id))} toggle={() => toggle(String(order.id))} />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The board's open list with «בחירת כמה הזמנות» above it: off, the list as
 * the board draws it (children); on, the ticked rows and the bar. Give it
 * `key={list}` so another tab starts with the switch off. `heading`: the
 * list's own title, on one row with the switch («מחכות לטיפול»).
 * `others`: what the heading counts and these rows never hold (rescue bags,
 * group buys).
 * @param {{ list: string, orders: any[], others?: number, onChanged: (order: any) => void, heading?: any, children: any }} props
 */
export default function OrdersBulkSelect({ list, orders, others = 0, onChanged, heading = null, children }) {
  const [on, setOn] = useState(false);
  return (
    <>
      <div className={`flex flex-wrap items-center gap-2 empty:hidden ${heading ? "justify-between" : "justify-end"}`}>
        {heading}
        <BulkSwitch list={list} orders={orders} on={on} setOn={setOn} />
      </div>
      {on ? <BulkRows list={list} orders={orders} others={others} onChanged={onChanged} /> : children}
    </>
  );
}
