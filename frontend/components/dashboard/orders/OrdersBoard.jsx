// @ts-check
"use client";

/**
 * Module:   OrdersBoard
 * Purpose:  The four order lists of the «הזמנות» tab — מחכות לטיפול /
 *           מאושרות / היום / הסתיימו — with a count on each tab, and the
 *           empty states: no order ever (approved copy) and an empty list.
 * Touches:  nothing — the page loads the orders; a changed order comes back
 *           through onChanged and moves list by itself (grouping is derived).
 * Related:  lib/product-orders.js (groupOrders), OrderCard.jsx
 * History:  MEH-3316 (creation; stage 4 of MEH-3216); MEH-3216 gaps («מה
 *           להכין» above the «היום» list); daily stock (27/11: «מה להכין» moved
 *           above the board as a week, OrderPrepList.jsx); MEH-3962 (the
 *           «לא שולמו» filter, shown only while an order is owed for);
 *           MEH-4200 (right after the owner adds an order, the list that
 *           holds it is open); MEH-4518 (a search by name or phone above
 *           the lists; while it is on, its results replace them);
 *           MEH-4464 («היום» and «הסתיימו» also hold group buys and bags,
 *           with a type filter); MEH-4296 («בחירת כמה הזמנות», OrdersBulkSelect)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Basket } from "@phosphor-icons/react";

import EmptyState from "@/components/ui/EmptyState";
import Button from "@/components/ui/Button";
import { LIST_KEYS, groupOrders } from "@/lib/product-orders";
import { owedOrders } from "@/lib/order-paid";  // MEH-3962
import { useAddedOrder } from "@/lib/added-order";  // MEH-4200
import PillChoice from "@/components/ui/PillChoice";  // MEH-4464
import { ITEM_KINDS } from "@/lib/owner-tool-items";  // MEH-4464
import { useOrderSearch } from "@/lib/order-search";  // MEH-4518
import OrderCard from "./OrderCard";
import { OrderSearchField, OrderSearchResults } from "./OrderSearch";
import Pressable from "@/components/ui/Pressable";
import ToolItemCard from "./ToolItemCard";  // MEH-4464
import OrdersBulkSelect from "./OrdersBulkSelect";  // MEH-4296

const Empty = /** @type {any} */ (EmptyState);
const PANEL_ID = "orders-panel";
const tabId = (/** @type {string} */ key) => `orders-tab-btn-${key}`;

const NO_TOOLS = { today: [], done: [] };

/** @param {{ lists: Record<string, any[]>, current: string, onPick: (key: string) => void }} props  lists: what each tab counts */
function ListTabs({ lists, current, onPick }) {
  const t = useTranslations("dashboard.producer.orders.tabs");
  // Roving tabindex (WAI-ARIA tabs): arrows move between tabs. The page is
  // RTL, so ArrowLeft is the NEXT tab. The handler sits on each tab, the
  // element that holds focus, not on the tablist (jsx-a11y
  // interactive-supports-focus, MEH-4467).
  const onKeyDown = (/** @type {React.KeyboardEvent<HTMLButtonElement>} */ e) => {
    const at = LIST_KEYS.indexOf(/** @type {any} */ (current));
    const last = LIST_KEYS.length - 1;
    const moves = { ArrowLeft: at + 1, ArrowRight: at - 1, Home: 0, End: last };
    const to = /** @type {Record<string, number>} */ (moves)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const key = LIST_KEYS[(to + LIST_KEYS.length) % LIST_KEYS.length];
    onPick(key);
    document.getElementById(tabId(key))?.focus();
  };
  return (
    <div role="tablist" aria-label={t("aria")} className="flex gap-1 overflow-x-auto border-b border-border">
      {LIST_KEYS.map((key) => (
        <Pressable
          key={key}
          id={tabId(key)}
          type="button"
          role="tab"
          aria-selected={current === key}
          aria-controls={PANEL_ID}
          tabIndex={current === key ? 0 : -1}
          data-testid={`orders-tab-${key}`}
          onClick={() => onPick(key)}
          onKeyDown={onKeyDown}
          className={`flex-1 min-w-0 min-h-touch px-1.5 text-sm leading-tight font-medium border-b-2 focus-ring ${
            current === key ? "border-primary text-primary" : "border-transparent text-fg-muted"
          }`}
        >
          {`${t(key)} (${lists[key].length})`}
        </Pressable>
      ))}
    </div>
  );
}

/** @param {{ orders: any[], onChanged: (order: any) => void, payLink?: string | null }} props */
function OrderList({ orders, onChanged, payLink = null }) {
  return (
    <ul className="space-y-3">
      {orders.map((order) => (
        <OrderCard key={order.id} order={order} onChanged={onChanged} payLink={payLink} />
      ))}
    </ul>
  );
}

/**
 * MEH-4464: «מה להציג» — all, or one kind. Shown only when the open list
 * holds more than one kind; a kind that is not in it is not offered.
 * @param {{ kinds: string[], value: string, onChange: (v: string) => void }} props
 */
function KindFilter({ kinds, value, onChange }) {
  const t = useTranslations("dashboard.producer.orders.tools");
  // Group buys and bags are named as the site's own lists name them.
  const tList = useTranslations("events.list");
  if (kinds.length < 2) return null;
  /** @type {Record<string, string>} */
  const listNames = { group_buy: tList("tab_group_buys"), bag: tList("tab_rescue") };
  const options = ["all", ...kinds].map((k) => ({ value: k, label: listNames[k] ?? t(`kind_${k}`) }));
  return <PillChoice label={t("filter")} hideLabel value={value} options={options} onChange={onChange} testId="orders-kind-filter" />;
}

/**
 * The open list's site orders and tool items, by the kind picked.
 * @param {{ orders: any[], tools: any[], kind: string, onChanged: (order: any) => void, payLink: string | null, ended: boolean, handOver?: boolean }} props
 */
function MixedList({ orders, tools, kind, onChanged, payLink, ended, handOver = false }) {
  const shownOrders = kind === "all" || kind === "order" ? orders : [];
  const shownTools = tools.filter((item) => kind === "all" || item.kind === kind);
  return (
    <ul className="space-y-3">
      {shownOrders.map((order) => (
        <OrderCard key={order.id} order={order} onChanged={onChanged} payLink={payLink} />
      ))}
      {shownTools.map((item) => (
        <ToolItemCard key={item.key} item={item} ended={ended} handOver={handOver} />
      ))}
    </ul>
  );
}

/** MEH-3962: «לא שולמו (N)», a toggle (aria-pressed) — on: only the orders
 * still owed for. One label in both states, so a screen reader hears one signal. Hidden at 0.
 * @param {{ count: number, on: boolean, onToggle: () => void }} props */
function OwedFilter({ count, on, onToggle }) {
  const t = useTranslations("dashboard.producer.orders.paid");
  if (count === 0) return null;
  return (
    <Button variant={on ? "secondary" : "outlined"} size="sm" aria-pressed={on} onClick={onToggle} data-testid="orders-owed-filter">
      {t("filter", { count })}
    </Button>
  );
}

/**
 * MEH-4200: the list the owner's just-added order sits in, once per order.
 * The board may have been drawn before the order loaded (or kept from an
 * earlier visit), so its first pick («מחכות לטיפול») would hide it.
 * @param {Record<string, any[]>} lists
 * @param {(key: string) => void} setCurrent
 */
function useOpenAddedOrder(lists, setCurrent) {
  const added = useAddedOrder();
  const [opened, setOpened] = useState(/** @type {string | null} */ (null));
  if (!added || added.id === opened) return;
  const key = LIST_KEYS.find((k) => lists[k].some((o) => o.id === added.id));
  if (!key) return;
  // Adjusting state while rendering, React's documented form for this.
  setOpened(added.id);
  setCurrent(key);
}

/**
 * MEH-4199: `payLink` — the business's prepay link, for each card's payment
 * reminder (null = none, or a staff view that doesn't read the business).
 * MEH-4464: `tools` — the group buys and bags of «היום» and «הסתיימו»
 * (lib/owner-tool-items.js toolLists).
 * MEH-4461: `handOver` — the staff view: each group buy and bag shows its
 * codes with «נמסר» in place, instead of a link to the owner's screen.
 * @param {{ orders: any[], onChanged: (order: any) => void, payLink?: string | null, tools?: { today: any[], done: any[] }, handOver?: boolean }} props
 */
export default function OrdersBoard({ orders, onChanged, payLink = null, tools = NO_TOOLS, handOver = false }) {
  const t = useTranslations("dashboard.producer.orders");
  const lists = groupOrders(orders);
  const owed = owedOrders(orders);
  const [current, setCurrent] = useState(lists.waiting.length || !lists.confirmed.length ? "waiting" : "confirmed");
  const [owedOnly, setOwedOnly] = useState(false);
  const search = useOrderSearch();
  const [kind, setKind] = useState("all");
  useOpenAddedOrder(lists, setCurrent);
  const toolsOf = (/** @type {string} */ key) => /** @type {any[]} */ (/** @type {any} */ (tools)[key] ?? []);
  const counted = Object.fromEntries(Object.keys(lists).map((key) => [key, [...lists[key], ...toolsOf(key)]]));
  const pick = (/** @type {string} */ key) => {
    setCurrent(key);
    setKind("all");
  };

  if (orders.length === 0 && tools.today.length + tools.done.length === 0) {
    return <Empty icon={Basket} circle title={t("title")} description={t("empty")} />;
  }
  // The last owed order marked paid ends the filter by itself.
  const filtering = owedOnly && owed.length > 0;
  const shown = lists[current];
  const shownTools = toolsOf(current);
  const kinds = ITEM_KINDS.filter((k) => (k === "order" ? shown.length > 0 : shownTools.some((item) => item.kind === k)));
  const shownKind = kinds.includes(/** @type {any} */ (kind)) ? kind : "all";
  return (
    <section className="space-y-3" data-testid="orders-board">
      <OrderSearchField search={search} />
      {search.active ? (
        <OrderSearchResults search={search} onChanged={onChanged} payLink={payLink} />
      ) : (
        <BoardLists
          {...{ counted, owed, filtering, current, pick, shown, shownTools, kinds, shownKind, setKind, onChanged, payLink, handOver }}
          onToggleOwed={() => setOwedOnly(!filtering)}
        />
      )}
    </section>
  );
}

/**
 * The owed filter, the tab row and the open list (the board without a search).
 * @param {{
 *   counted: Record<string, any[]>, owed: any[], filtering: boolean, current: string,
 *   pick: (key: string) => void, shown: any[], shownTools: any[], kinds: string[],
 *   shownKind: string, setKind: (kind: string) => void, onChanged: (order: any) => void,
 *   payLink: string | null, onToggleOwed: () => void, handOver?: boolean,
 * }} props
 */
function BoardLists({ counted, owed, filtering, current, pick, shown, shownTools, kinds, shownKind, setKind, onChanged, payLink, onToggleOwed, handOver = false }) {
  const t = useTranslations("dashboard.producer.orders");
  return (
    <>
      <OwedFilter count={owed.length} on={filtering} onToggle={onToggleOwed} />
      {filtering ? (
        <div data-testid="orders-owed-list">
          <OrderList orders={owed} onChanged={onChanged} payLink={payLink} />
        </div>
      ) : (
        <>
          <ListTabs lists={counted} current={current} onPick={pick} />
          <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId(current)} className="space-y-3">
            <KindFilter kinds={kinds} value={shownKind} onChange={setKind} />
            <OrdersBulkSelect key={current} list={current} orders={shown} onChanged={onChanged}>
              {shown.length + shownTools.length === 0 ? (
                <p className="text-sm text-fg-muted py-6 text-center" data-testid="orders-empty-list">{t("empty_list")}</p>
              ) : (
                <MixedList orders={shown} tools={shownTools} kind={shownKind} onChanged={onChanged} payLink={payLink} ended={current === "done"} handOver={handOver} />
              )}
            </OrdersBulkSelect>
          </div>
        </>
      )}
    </>
  );
}
