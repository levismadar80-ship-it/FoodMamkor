// @ts-check
"use client";

/**
 * Module:   OrdersWaiting
 * Purpose:  «מחכות לטיפול»: the orders the business still has to answer, as
 *           the first thing on the «הזמנות» tab (Sapir 23/12, mockup A). An
 *           order nobody answers in time is cancelled, and on a phone its
 *           card used to start on the second screen. The nearest deadline
 *           comes first; one card is open and the others are short rows, so
 *           ten new orders are not ten screens. Gone when nothing waits.
 * Touches:  nothing: the page loads the orders, and a changed one comes back
 *           through onChanged and leaves the section by itself.
 * Does NOT: hold orders that wait for the customer's answer to a proposal
 *           (nothing to do on them; a tab of OrdersBoard.jsx).
 * Related:  lib/product-orders.js (groupOrders), OrderCard.jsx,
 *           OrdersBulkSelect.jsx («בחירת כמה הזמנות»), OrdersBoard.jsx
 * History:  23/12/2026 (creation, Refs MEH-4467)
 */

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";

import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";
import ShowMore from "@/components/ui/ShowMore";
import SmallTitle from "@/components/ui/SmallTitle";
import { dayLabel, groupOrders, hhmm, shekelsText, toPayAgorot } from "@/lib/product-orders";
import useOrderSeen from "@/lib/use-order-seen"; // MEH-4858
import OrderCard, { isUnpriced, useLineText } from "./OrderCard";
import OrdersBulkSelect from "./OrdersBulkSelect";

// More than this and the rest wait behind «כל ההזמנות שמחכות».
const SHOWN = 5;

/** A waiting order, closed: who, what, how much and until when. @param {{ order: any, onOpen: () => void }} props */
function WaitingRow({ order, onOpen }) {
  const t = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  const lineText = useLineText();
  const row = useRef(/** @type {HTMLLIElement | null} */ (null));
  useOrderSeen(row, order); // MEH-4858: the row names the buyer and the order, so it counts as seen
  const what = order.is_custom ? t("card.custom_guests", { guests: order.guests ?? 0 }) : order.items.map(lineText).join(", ");
  return (
    <li ref={row}>
      <Pressable
        onClick={onOpen}
        aria-expanded={false}
        className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-start focus-ring hover:bg-background-alt"
        data-testid="orders-waiting-row"
      >
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 flex-1 basis-24 truncate own-direction font-bold text-text">{order.customer_name}</span>
            <SmallTitle as="span" className="max-w-full">
              {isUnpriced(order) ? t("card.custom_no_price") : t("card.total", { total: shekelsText(toPayAgorot(order)) })}
            </SmallTitle>
          </span>
          <span className="block truncate text-sm text-fg-muted">{what}</span>
          {order.expires_at && (
            <span className="block text-sm text-warning-800">
              {t("waiting.answer_by", { when: `${dayLabel(order.expires_at, locale)}, ${hhmm(order.expires_at)}` })}
            </span>
          )}
        </span>
        <CaretDown size={18} className="shrink-0 text-fg-muted" aria-hidden="true" />
      </Pressable>
    </li>
  );
}

/**
 * The open card and the closed rows. The open one is held by its id, not by
 * its place: a new order that arrives with a nearer deadline is drawn above
 * it, and never takes the card (or a price half typed in it) from under her.
 * @param {{ orders: any[], onChanged: (order: any) => void, payLink: string | null }} props
 */
function WaitingList({ orders, onChanged, payLink }) {
  const t = useTranslations("dashboard.producer.orders");
  const [openId, setOpenId] = useState(orders[0].id);
  const [all, setAll] = useState(false);
  const list = useRef(/** @type {HTMLUListElement | null} */ (null));
  const moved = useRef(false);
  // The open order was answered: the next in line opens.
  if (!orders.some((o) => o.id === openId)) setOpenId(orders[0].id);
  // The row she tapped, or the card she answered, is gone, so the focus moves
  // to the card now open. One answered elsewhere leaves the focus alone.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    /** @type {HTMLElement | null | undefined} */ (list.current?.querySelector("[data-open]"))?.focus();
  }, [openId]);
  const changed = (/** @type {any} */ order) => {
    if (order.id === openId && order.status !== "pending") moved.current = true;
    onChanged(order);
  };
  const shown = all ? orders : orders.filter((o, index) => index < SHOWN || o.id === openId);
  return (
    <>
      <ul ref={list} className="space-y-3">
        {shown.map((order) =>
          order.id === openId ? (
            <OrderCard key={order.id} order={order} onChanged={changed} payLink={payLink} inWaiting />
          ) : (
            <WaitingRow
              key={order.id}
              order={order}
              onOpen={() => {
                moved.current = true;
                setOpenId(order.id);
              }}
            />
          ),
        )}
      </ul>
      {orders.length > SHOWN && (
        <ShowMore
          size="inline"
          expanded={all}
          onClick={() => setAll(!all)}
          label={all ? t("customers.show_less") : t("waiting.show_all", { count: orders.length })}
          data-testid="orders-waiting-all"
        />
      )}
    </>
  );
}

/**
 * How many were approved since the section last filled up; shown once it is
 * empty, so the last «לאשר» does not end in a section that just vanished.
 * Read from the orders themselves, so one answered in the search or the
 * calendar counts too. Any other way out (declined, a proposal, cancelled)
 * starts the count over: «אושרה» must not follow it.
 * @param {any[]} orders @param {any[]} waiting
 */
function useApproved(orders, waiting) {
  const ids = waiting.map((o) => o.id);
  const [seen, setSeen] = useState(ids);
  const [approved, setApproved] = useState(0);
  if (seen.length !== ids.length || seen.some((id) => !ids.includes(id))) {
    const left = seen.filter((id) => !ids.includes(id));
    const allApproved = left.every((id) => orders.find((o) => o.id === id)?.status === "confirmed");
    setSeen(ids);
    if (seen.length === 0 || !allApproved) setApproved(0);
    else setApproved(approved + left.length);
  }
  return waiting.length === 0 ? approved : 0;
}

/**
 * `children`: the rest of the tab, under the section. It is wrapped, not
 * placed beside, so the live region can stay in the page at 0 orders (a
 * screen reader hears only a region that was there first) and add no gap.
 * @param {{ orders: any[], onChanged: (order: any) => void, payLink?: string | null, children?: any }} props
 */
export default function OrdersWaiting({ orders, onChanged, payLink = null, children = null }) {
  const t = useTranslations("dashboard.producer.orders");
  const { waiting } = groupOrders(orders);
  const approved = useApproved(orders, waiting);
  return (
    <div className="flex flex-col gap-6">
      <p role="status" className={approved ? "text-sm font-medium text-green-700" : "sr-only"} data-testid="orders-waiting-done">
        {approved ? t("bulk.moved_confirm", { n: approved }) : ""}
      </p>
      {waiting.length > 0 && (
        <section className="space-y-3" aria-labelledby="orders-waiting-title" data-testid="orders-waiting">
          <OrdersBulkSelect
            list="waiting"
            orders={waiting}
            onChanged={onChanged}
            heading={
              <Heading level={2} variant="sans" id="orders-waiting-title" className="font-bold text-lg text-text">
                {`${t("tabs.waiting")} (${waiting.length})`}
              </Heading>
            }
          >
            <WaitingList orders={waiting} onChanged={onChanged} payLink={payLink} />
          </OrdersBulkSelect>
        </section>
      )}
      {children}
    </div>
  );
}
