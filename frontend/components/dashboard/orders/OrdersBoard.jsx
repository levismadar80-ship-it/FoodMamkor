// @ts-check
"use client";

/**
 * Module:   OrdersBoard
 * Purpose:  The order lists of the «הזמנות» tab — מאושרות / היום / הסתיימו,
 *           and first «מחכות לתשובת הלקוח» while the business has a proposal
 *           out — with a count on each tab, and the empty states: no order
 *           ever (approved copy) and an empty list.
 * Does NOT: show the orders that wait for the business's answer; those are
 *           the section above it (OrdersWaiting.jsx).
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
 *           with a type filter); MEH-4296 («בחירת כמה הזמנות», OrdersBulkSelect);
 *           MEH-4774 (the «עבר המועד» filter: orders whose window is over and
 *           nobody closed); 23/12 (Sapir: «מחכות לטיפול» left the tabs for
 *           a section of its own at the top of the page); 28/12 (an order handed
 *           over closes to a line with a check, and a flower ends the list,
 *           HandedMoment.jsx); MEH-4467 (the
 *           «מבקשים שינוי» filter: a customer asks to move an approved order)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Basket } from "@phosphor-icons/react";

import EmptyState from "@/components/ui/EmptyState";
import { buttonLook } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { LIST_KEYS, groupOrders, pastDueOrders } from "@/lib/product-orders";
import { owedOrders } from "@/lib/order-paid";  // MEH-3962
import { useAddedOrder } from "@/lib/added-order";  // MEH-4200
import PillChoice from "@/components/ui/PillChoice";  // MEH-4464
import { ITEM_KINDS } from "@/lib/owner-tool-items";  // MEH-4464
import { useOrderSearch } from "@/lib/order-search";  // MEH-4518
import { useListFold } from "@/lib/use-list-fold";
import { HandedEnd, HandedLine, HandedLineProvider, useHandedMoment } from "./HandedMoment";
import OrderCard from "./OrderCard";
import { OrderSearchField, OrderSearchResults } from "./OrderSearch";
import Pressable from "@/components/ui/Pressable";
import { DISCOVERY_CHIP, DISCOVERY_CHIP_IDLE, DISCOVERY_CHIP_SELECTED } from "@/components/ui/discovery-chip";
import ToolItemCard from "./ToolItemCard";  // MEH-4464
import useTabsKeyboard from "@/hooks/useTabsKeyboard";
import { uiNames } from "@/components/ui/UiNames";
import OrdersBulkSelect from "./OrdersBulkSelect";  // MEH-4296

const PREVIEW_PATH = "/producer/dashboard/orders/preview";
const Empty = /** @type {any} */ (EmptyState);
const PANEL_ID = "orders-panel";
const tabId = (/** @type {string} */ key) => `orders-tab-btn-${key}`;

/** The one status a tab's name says; «היום» and «הסתיימו» hold several. @type {Record<string, string>} */
const TAB_STATUS = { proposed: "change_proposed", confirmed: "confirmed" };

const NO_TOOLS = { today: [], done: [] };

/** The tabs on screen: «מחכות לתשובת הלקוח» only while it holds an order. @param {Record<string, any[]>} lists */
const tabKeys = (lists) => LIST_KEYS.filter((key) => key !== "proposed" || lists.proposed.length > 0);

// Under the site header and the dashboard's own tabs (--dash-nav-h; order staff
// have none). Not pinned on a phone on its side, nor at very large text, where
// the tabs above it do not stay either.
const PINNED =
  "[@media(min-height:500px)]:sticky top-[calc(var(--chrome-top,82px)+var(--dash-nav-h,0px)-max(0px,(1rem-20px)*999))] z-orders-lists bg-background -mx-4 px-4 py-1.5";

/** @type {Record<string, string>} */
const FILTER_LABEL = { asked: "change_request.filter", past: "past_due.filter", owed: "paid.filter" };

/**
 * The one row that says which orders are shown (Sapir 01/01/2027): the lists
 * (`counted`), then «מבקשים שינוי (N)» (MEH-4467), «עבר המועד (N)» (MEH-4774) and «לא שולמו (N)» (MEH-3962)
 * while they hold an order. One is picked at a time, and the row stays on
 * screen while the orders scroll, as on the discovery pages.
 * @param {{ counted: Record<string, any[]>, picks: Record<string, any[]>, current: string, onPick: (key: string) => void }} props
 */
function ListChips({ counted, picks, current, onPick }) {
  const t = useTranslations("dashboard.producer.orders");
  const extra = Object.keys(picks).filter((key) => picks[key].length > 0);
  const label = (/** @type {string} */ key) =>
    key in picks
      ? t(FILTER_LABEL[key], { count: picks[key].length })
      : `${t(`tabs.${key}`)} (${counted[key].length})`;
  // The handler sits on each tab, the element that holds focus, not on the
  // tablist (jsx-a11y interactive-supports-focus, MEH-4467).
  const onKeyDown = useTabsKeyboard(onPick);
  return (
    <div className={PINNED} data-top-bar="always" data-testid="orders-lists">
      <div role="tablist" aria-label={t("tabs.aria")} className="flex gap-2 overflow-x-auto scrollbar-hide chip-scroll-fade-mask -mx-4 px-4 py-1">
        {[...tabKeys(counted), ...extra].map((key) => (
          <Pressable
            key={key}
            id={tabId(key)}
            type="button"
            role="tab"
            aria-selected={current === key}
            aria-controls={PANEL_ID}
            tabIndex={current === key ? 0 : -1}
            data-tab-value={key}
            data-testid={`orders-tab-${key}`}
            onClick={() => onPick(key)}
            onKeyDown={onKeyDown}
            className={`${DISCOVERY_CHIP} shrink-0 focus-ring ${current === key ? DISCOVERY_CHIP_SELECTED : DISCOVERY_CHIP_IDLE}`}
          >
            {label(key)}
          </Pressable>
        ))}
      </div>
    </div>
  );
}

/**
 * The open list: a card per order, a short line for one just handed over
 * (`closing`), then the tool items.
 * @param {{ orders: any[], onChanged: (order: any, height: number) => void, payLink?: string | null, listStatus?: string, closing?: { id: string, height: number }[], children?: any[] }} props
 */
function OrderList({ orders, onChanged, payLink = null, listStatus, closing = [], children = [] }) {
  const heightOf = new Map(closing.map((line) => [line.id, line.height]));
  const rows = orders.map((order) => ({ order, key: heightOf.has(order.id) ? `${order.id}:handed` : String(order.id) }));
  const list = useListFold([...rows.map((row) => row.key), ...children.map((child) => String(child.key))], true);
  return (
    <ul className="space-y-3" ref={list}>
      {rows.map(({ order, key }, i) =>
        heightOf.has(order.id) ? (
          <HandedLine key={key} order={order} height={heightOf.get(order.id) ?? 0} />
        ) : (
          <OrderCard
            key={key}
            order={order}
            onChanged={(updated) => onChanged(updated, /** @type {HTMLElement | undefined} */ (list.current?.children[i])?.offsetHeight ?? 0)}
            payLink={payLink}
            listStatus={listStatus}
          />
        ),
      )}
      {children}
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
 * @param {{ orders: any[], tools: any[], kind: string, onChanged: (order: any, height: number) => void, payLink: string | null, listStatus?: string, ended: boolean, handOver?: boolean, closing: { id: string, height: number }[] }} props
 */
function MixedList({ orders, tools, kind, onChanged, payLink, listStatus, ended, handOver = false, closing }) {
  const shownOrders = kind === "all" || kind === "order" ? orders : [];
  const shownTools = tools.filter((item) => kind === "all" || item.kind === kind);
  return (
    <OrderList orders={shownOrders} onChanged={onChanged} payLink={payLink} listStatus={listStatus} closing={closing}>
      {shownTools.map((item) => (
        <ToolItemCard key={item.key} item={item} ended={ended} handOver={handOver} />
      ))}
    </OrderList>
  );
}

/**
 * MEH-4200: the list the owner's just-added order sits in, once per order.
 * The board may have been drawn before the order loaded (or kept from an
 * earlier visit), so its first pick could hide it.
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

// MEH-4821: a handful of orders is all on the screen; a search over them only
// takes the top of it. The board holds every order while there are this few.
const SEARCH_FROM = 5;

/**
 * MEH-4199: `payLink` — the business's prepay link, for each card's payment
 * reminder (null = none, or a staff view that doesn't read the business).
 * MEH-4464: `tools` — the group buys and bags of «היום» and «הסתיימו»
 * (lib/owner-tool-items.js toolLists).
 * MEH-4461: `handOver` — the staff view: each group buy and bag shows its
 * codes with «נמסר» in place, instead of a link to the owner's screen.
 * MEH-4882: `canPractice` — ordering is set up and she is the owner, so the
 * empty board offers a practice order (she picked this place, 26/12).
 * MEH-4821: `action` — a quiet button on the row above the list (the owner's
 * «לפי תאריך»), beside «בחירת כמה הזמנות».
 * @param {{ action?: any, orders: any[], onChanged: (order: any) => void, payLink?: string | null, tools?: { today: any[], done: any[] }, handOver?: boolean, searchable?: boolean, canPractice?: boolean }} props
 */
export default function OrdersBoard({ orders, onChanged, payLink = null, tools = NO_TOOLS, handOver = false, searchable = true, canPractice = false, action = null }) {
  const t = useTranslations("dashboard.producer.orders");
  const lists = groupOrders(orders);
  /** @type {Record<string, any[]>} */
  const picks = { asked: orders.filter((o) => o.change_request), past: pastDueOrders(orders), owed: owedOrders(orders) };
  const [current, setCurrent] = useState(lists.proposed.length && !lists.confirmed.length ? "proposed" : "confirmed");
  // The customer answered the last proposal: its tab is gone, so the list the
  // order most likely moved to is open instead of a panel with no tab. Set, not
  // derived: a later proposal must not pull her back out of «מאושרות».
  if (current === "proposed" && lists.proposed.length === 0) setCurrent("confirmed");
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  const search = useOrderSearch();
  const [kind, setKind] = useState("all");
  useOpenAddedOrder(lists, setCurrent);
  const moment = useHandedMoment({
    orders,
    tools: /** @type {any} */ (tools),
    onChanged,
    onLeft: () => {
      if (document.activeElement !== document.body) return;
      document.getElementById(tabId(picked ?? current))?.focus({ preventScroll: true });
    },
  });
  // The last order marked (paid, handed over, did not come) ends its filter by
  // itself, for good: the next window that passes must not bring it back.
  const held = (/** @type {string} */ key) => picks[key].length > 0 || moment.closing.some((line) => line.list === key);
  if (picked && !held(picked)) setPicked(null);
  const toolsOf = (/** @type {string} */ key) => /** @type {any[]} */ (/** @type {any} */ (tools)[key] ?? []);
  const counted = Object.fromEntries(LIST_KEYS.map((key) => [key, [...lists[key], ...toolsOf(key)]]));
  const pick = (/** @type {string} */ key) => {
    setPicked(key in picks ? key : null);
    if (!(key in picks)) setCurrent(key);
    setKind("all");
  };

  if (orders.length === 0 && tools.today.length + tools.done.length === 0) {
    // The older orders are still a tap away when nothing is open (`action`).
    return (
      <div className="space-y-3">
        {action}
        <Empty
          icon={Basket}
          circle
          title={t("empty_title")}
          description={t("empty")}
          action={canPractice && (
            <Link href={PREVIEW_PATH} className={buttonLook("outlined", "md")} data-testid="orders-practice">
              {t("practice_try")}
            </Link>
          )}
        />
      </div>
    );
  }
  const only = picked && held(picked) ? picked : null;
  const shown = lists[current];
  const shownTools = toolsOf(current);
  const kinds = ITEM_KINDS.filter((k) => (k === "order" ? shown.length > 0 : shownTools.some((item) => item.kind === k)));
  const shownKind = kinds.includes(/** @type {any} */ (kind)) ? kind : "all";
  return (
    <section className="space-y-3" data-testid="orders-board">
      {searchable && (orders.length >= SEARCH_FROM || search.query) && <OrderSearchField search={search} />}
      {search.active ? (
        <>
          {action}
          <OrderSearchResults search={search} board={orders} onChanged={(updated) => moment.changed(updated)} payLink={payLink} />
        </>
      ) : (
        <BoardLists
          {...{ counted, picks, only, current, pick, shown, shownTools, kinds, shownKind, setKind, onChanged, payLink, handOver, action, orders, moment }}
        />
      )}
    </section>
  );
}

/** A list with nothing in it: just ended by a hand-over, or simply empty. @param {{ flower: boolean, moment: ReturnType<typeof useHandedMoment> }} props */
function EmptyList({ flower, moment }) {
  const t = useTranslations("dashboard.producer.orders");
  if (flower) return <HandedEnd count={moment.count} bloomRef={moment.bloomRef} />;
  return <p className="text-sm text-fg-muted py-6 text-center" data-testid="orders-empty-list">{t("empty_list")}</p>;
}

/**
 * The chips and the open list (the board without a search).
 * @param {{
 *   counted: Record<string, any[]>, picks: Record<string, any[]>, only: string | null, current: string,
 *   pick: (key: string) => void, shown: any[], shownTools: any[], kinds: string[],
 *   shownKind: string, setKind: (kind: string) => void, onChanged: (order: any) => void,
 *   payLink: string | null, handOver?: boolean, action?: any,
 *   orders: any[], moment: ReturnType<typeof useHandedMoment>,
 * }} props
 */
function BoardLists({ counted, picks, only, current, pick, shown, shownTools, kinds, shownKind, setKind, onChanged, payLink, handOver = false, action = null, orders, moment }) {
  const t = useTranslations("dashboard.producer.orders");
  const open = only ?? current;
  // «לא שולמו» keeps an order that was handed over, so nothing closes there.
  const closes = only ? only === "past" : current === "confirmed" || current === "today";
  const closing = moment.closing.filter((line) => line.list === open);
  // A line on its way out keeps the place its card had in the list.
  const withClosing = (/** @type {any[]} */ list) =>
    closing.length === 0 ? list : orders.filter((o) => list.includes(o) || closing.some((line) => line.id === o.id));
  const changed = (/** @type {any} */ updated, /** @type {number} */ height) => moment.changed(updated, closes ? { height, list: open } : undefined);
  const listed = withClosing(shown);
  const last = orders.find((o) => o.id === closing.at(-1)?.id);
  const flower = !only && listed.length + shownTools.length === 0 && moment.ended.includes(current) && moment.count > 0;
  const said = flower ? t("bulk.moved_handed", { n: moment.count }) : "";
  // The last «עבר המועד» order keeps its chip and its line of help until its line leaves.
  const drawn = only === "past" ? { ...picks, past: picks.past.length > 0 ? picks.past : withClosing([]) } : picks;
  return (
    <HandedLineProvider value={closes}>
      <ListChips counted={counted} picks={drawn} current={open} onPick={pick} />
      <p role="status" className="sr-only" data-testid="orders-handed-status">
        {last ? `${last.customer_name}: ${t("status.handed")}` : said}
      </p>
      <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId(open)} className="space-y-3">
        {only ? (
          <div className="space-y-3" data-testid={`orders-${only}-list`}>
            {action}
            {only === "past" && <p className="text-sm text-fg-muted">{uiNames(t("past_due.hint", { count: drawn.past.length }))}</p>}
            <OrderList key={only} orders={withClosing(picks[only])} onChanged={changed} payLink={payLink} closing={closing} />
          </div>
        ) : (
          <>
            <KindFilter kinds={kinds} value={shownKind} onChange={setKind} />
            <OrdersBulkSelect key={current} list={current} orders={shown} others={shownTools.length} onChanged={onChanged} heading={action}>
              {listed.length + shownTools.length === 0 ? (
                <EmptyList flower={flower} moment={moment} />
              ) : (
                <MixedList key={shownKind} orders={listed} tools={shownTools} kind={shownKind} onChanged={changed} payLink={payLink} listStatus={TAB_STATUS[current]} ended={current === "done"} handOver={handOver} closing={closing} />
              )}
            </OrdersBulkSelect>
          </>
        )}
      </div>
    </HandedLineProvider>
  );
}
