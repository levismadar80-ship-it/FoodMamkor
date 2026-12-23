// @ts-check
"use client";

/**
 * Module:   OrdersCalendar
 * Purpose:  The owner's orders by date — a day, a week (Sunday to Saturday)
 *           or a month — with three numbers on top (orders, their sum, what
 *           is still to collect) and each day's orders under its heading with
 *           the day's count and sum. Cake it's «יומן הזמנות», Sapir 9/12/2026.
 * Touches:  GET /producers/me/product-orders?from&to via
 *           lib/product-orders.js loadOrdersBetween.
 * Does NOT: decide what counts (lib/order-calendar.js) or draw a day
 *           (OrdersCalendarDay.jsx). The status lists stay in OrdersBoard.jsx.
 * Related:  orders/page.js (puts it beside the board) · ui/PillChoice.jsx
 * History:  Refs MEH-3962 (creation, 9/12/2026)
 *
 * 5-state: 0 orders in the range → one line saying so (per view); 1 day or
 * many → one section each; a row is closed until tapped, then its full card
 * opens under it.
 */

import { useCallback, useEffect, useState } from "react";
import { MARKET } from "@/lib/site-region"; // MEH-4444: the currency sign is the market's
import { useLocale, useTranslations } from "next-intl";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import InlineMessage from "@/components/ui/InlineMessage";
import PillChoice from "@/components/ui/PillChoice";
import { SkeletonBlock } from "@/components/Skeleton";
import { formatDate } from "@/lib/format-date";
import { loadOrdersBetween, shekelsText } from "@/lib/product-orders";
import { VIEWS, dayGroups, rangeOf, shift, summary } from "@/lib/order-calendar";
import useIsraelToday from "@/lib/use-israel-today";
import OrdersCalendarDay from "./OrdersCalendarDay";

/** @param {{ label: string, value: string, tone?: string, testId: string }} props */
function Stat({ label, value, tone = "bg-surface-card", testId }) {
  return (
    <div className={`rounded-lg border border-border p-3 ${tone}`} data-testid={testId}>
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="text-lg font-bold tabular-nums text-text">{value}</div>
    </div>
  );
}

/** @param {{ orders: any[] }} props */
function Stats({ orders }) {
  const t = useTranslations("dashboard.producer.orders.calendar");
  const tOrders = useTranslations("dashboard.producer.orders");
  const s = summary(orders);
  return (
    <div className="grid grid-cols-3 gap-2">
      <Stat label={tOrders("title")} value={String(s.count)} testId="calendar-stat-count" />
      <Stat label={t("stat_total")} value={`${shekelsText(s.totalAgorot)}\u00A0${MARKET.currencySymbol}`} testId="calendar-stat-total" />
      <Stat label={t("stat_to_collect")} value={`${shekelsText(s.toCollectAgorot)}\u00A0${MARKET.currencySymbol}`} tone="bg-primary/5" testId="calendar-stat-to-collect" />
    </div>
  );
}

/** «25.10 – 31.10.2026» / «דצמבר 2026» / the day. @param {{ view: string, from: string, to: string }} props */
function RangeTitle({ view, from, to }) {
  const locale = useLocale();
  if (view === "month") return <>{formatDate(from, locale, "monthYear")}</>;
  if (view === "week") return <>{`${formatDate(from, locale, "dayMonthShort")} – ${formatDate(to, locale, "numeric")}`}</>;
  return <>{formatDate(from, locale, "long")}</>;
}

/** @param {{ view: "day"|"week"|"month", anchor: string, onMove: (a: string) => void, today: string }} props */
function RangeNav({ view, anchor, onMove, today }) {
  const t = useTranslations("dashboard.producer.orders.calendar");
  const tOrders = useTranslations("dashboard.producer.orders");
  const { from, to } = rangeOf(view, anchor);
  return (
    <div className="flex items-center gap-2">
      <IconButton label={t("previous")} onClick={() => onMove(shift(view, anchor, -1))} className="text-text">
        <CaretRight size={20} aria-hidden="true" />
      </IconButton>
      <span className="flex-1 text-center font-semibold text-text" aria-live="polite" data-testid="calendar-range">
        <RangeTitle view={view} from={from} to={to} />
      </span>
      <IconButton label={t("next")} onClick={() => onMove(shift(view, anchor, 1))} className="text-text">
        <CaretLeft size={20} aria-hidden="true" />
      </IconButton>
      <Button variant="outlined" size="sm" onClick={() => onMove(today)} disabled={today >= from && today <= to}>
        {tOrders("tabs.today")}
      </Button>
    </div>
  );
}

/**
 * The orders of the shown range. The answer is kept with the range it is for,
 * so a new range reads as loading without a reset inside the effect.
 * @param {"day"|"week"|"month"} view @param {string} anchor
 */
function useRangeOrders(view, anchor) {
  const [state, setState] = useState(/** @type {{ key: string, orders: any[] | null, failed: boolean }} */ ({ key: "", orders: null, failed: false }));
  const [tick, setTick] = useState(0);
  const { from, to } = rangeOf(view, anchor);
  const key = `${from}/${to}/${tick}`;
  useEffect(() => {
    let live = true;
    loadOrdersBetween(from, to).then(
      (orders) => live && setState({ key, orders, failed: false }),
      () => live && setState({ key, orders: null, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [from, to, key]);
  const replace = useCallback((/** @type {any} */ changed) => {
    setState((s) => ({ ...s, orders: (s.orders ?? []).map((o) => (o.id === changed.id ? changed : o)) }));
  }, []);
  const current = state.key === key;
  return {
    orders: current ? state.orders : null,
    failed: current && state.failed,
    replace,
    retry: () => setTick((n) => n + 1),
  };
}

/**
 * `onChanged` is the page's own update, so the status board, the prep list
 * and the tab counts see an order changed here too. `board`: the page's own
 * orders; one answered in «מחכות לטיפול», above this view, reads here as it
 * is now and not as it was when the range loaded.
 * @param {{ board?: any[], payLink?: string | null, onChanged?: (order: any) => void }} props
 */
export default function OrdersCalendar({ board = [], payLink = null, onChanged }) {
  const t = useTranslations("dashboard.producer.orders");
  const today = useIsraelToday();
  const [view, setView] = useState(/** @type {"day"|"week"|"month"} */ ("week"));
  const [anchor, setAnchor] = useState(today);
  const { orders: loaded, failed, replace, retry } = useRangeOrders(view, anchor);
  const answered = new Map(board.filter((o) => o.status !== "pending").map((o) => [o.id, o]));
  const orders = loaded && loaded.map((o) => (o.status === "pending" && answered.get(o.id)) || o);
  const changed = (/** @type {any} */ order) => {
    replace(order);
    onChanged?.(order);
  };
  const groups = dayGroups(orders ?? []);
  const tProducer = useTranslations("dashboard.producer");
  // «חודש» and «תקופה» already exist as words; one key each (messages hygiene).
  const label = (/** @type {string} */ v) => (v === "month" ? t("settings.horizon_30") : t(`calendar.view_${v}`));
  const options = VIEWS.map((v) => ({ value: v, label: label(v) }));
  return (
    <div className="space-y-4" data-testid="orders-calendar">
      <PillChoice label={tProducer("insights_period.label")} hideLabel value={view} options={options} onChange={(v) => setView(/** @type {any} */ (v))} testId="calendar-view" />
      <RangeNav view={view} anchor={anchor} onMove={setAnchor} today={today} />
      {failed && (
        <InlineMessage tone="error">
          {t("load_error")}{" "}
          <Button variant="text" size="sm" onClick={retry}>{t("retry")}</Button>
        </InlineMessage>
      )}
      {!failed && orders === null && <SkeletonBlock className="h-40 w-full" />}
      {orders !== null && (
        <>
          <Stats orders={orders} />
          {groups.length === 0 ? (
            <p className="text-sm text-fg-muted" data-testid="calendar-empty">{t(`calendar.empty_${view}`)}</p>
          ) : (
            groups.map((group) => <OrdersCalendarDay key={group.day} group={group} today={today} onChanged={changed} payLink={payLink} />)
          )}
        </>
      )}
    </div>
  );
}
