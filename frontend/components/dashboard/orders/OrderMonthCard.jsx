// @ts-check
"use client";

/**
 * Module:   OrderMonthCard
 * Purpose:  «סיכום החודש» on the owner's orders tab: one month's orders, what
 *           they come to, what was received, the cost and what is left, with
 *           the files to download (OrderFiles). One closed row under the
 *           orders, with the month, its orders and their sum (MEH-4821).
 * Touches:  GET /producers/me/product-orders/month via lib/order-month.js.
 * Does NOT: show to order staff (the page mounts it for the owner only, and
 *           the route refuses staff: the cost is hers), or issue a receipt.
 * Related:  components/dashboard/orders/OrderCustomersCard.jsx (the same card
 *           shape and CSV), backend/app/services/product_order_month_report.py
 * History:  MEH-3962 (creation, 09/12/2026) · MEH-4572 (מה נמכר הכי הרבה, 10/12/2026) ·
 *           MEH-4575 (מאיפה הגיעו ההזמנות) · MEH-3180 (הזמנות שבית העסק ביטל) ·
 *           MEH-3962 follow-up (כל ההזמנות, חודש או שנה, 25/12/2026)
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import OrderFiles from "@/components/dashboard/orders/OrderFiles";
import PeriodStepper from "@/components/dashboard/orders/PeriodStepper";
import Button from "@/components/ui/Button";
import DisclosureRow from "@/components/ui/DisclosureRow";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { SkeletonBlock } from "@/components/Skeleton";
import { ChartLineUp } from "@phosphor-icons/react";
import { formatDate } from "@/lib/format-date";
import { loadMonth, shiftMonth } from "@/lib/order-month";
import { ORDERS_CHANGED_EVENT, shekelsText } from "@/lib/product-orders";
import useIsraelToday from "@/lib/use-israel-today";
import { ORDER_CHANNELS } from "@/lib/server-lists";

const MONTH_CHARS = 7; // "2026-12" out of "2026-12-09"

/** @param {{ data: import("@/lib/order-month").OrdersMonth }} props */
function MonthFacts({ data }) {
  const t = useTranslations("dashboard.producer.orders.month");
  const facts = [
    ["orders", t("orders", { count: data.orders })],
    ["total", t("total", { total: shekelsText(data.total_agorot) })],
    ["received", t("received", { total: shekelsText(data.received_agorot) })],
  ];
  // MEH-3180: orders the business accepted and then cancelled. None → no line;
  // the server sends no numbers while the line is switched off.
  const cancelled = data.cancelled_by_business ?? 0;
  const accepted = data.accepted_orders ?? 0;
  if (cancelled > 0 && accepted > 0) facts.splice(1, 0, ["cancelled", t("cancelled", { cancelled, accepted })]);
  if (data.cost_agorot !== null) facts.push(["cost", t("cost", { total: shekelsText(data.cost_agorot) })]);
  if (data.left_agorot !== null) facts.push(["left", t("left", { total: shekelsText(data.left_agorot) })]);
  return (
    <>
      <ul className="space-y-1 text-sm text-text">
        {facts.map(([key, text]) => (
          <li key={key} data-testid={`orders-month-${key}`}>{text}</li>
        ))}
      </ul>
      {data.without_cost > 0 && (
        <p className="text-xs text-fg-muted" data-testid="orders-month-without-cost">
          {t("without_cost", { count: data.without_cost })}
        </p>
      )}
    </>
  );
}

/** MEH-4572: the month's best sellers, largest sum first (the server ranks
 * and cuts to five). No lines → no list.
 * @param {{ data: import("@/lib/order-month").OrdersMonth }} props */
function TopProducts({ data }) {
  const t = useTranslations("dashboard.producer.orders.month");
  if (data.top_products.length === 0) return null;
  return (
    <div className="space-y-1" data-testid="orders-month-top">
      <Heading level={3} size={4}>{t("top_title")}</Heading>
      <ol className="space-y-1 text-sm text-text">
        {data.top_products.map((row) => (
          <li key={`${row.name}|${row.variant_name ?? ""}`} className="flex justify-between gap-3">
            <span>{row.variant_name ? t("top_variant", { name: row.name, variant: row.variant_name }) : row.name}</span>
            <span className="shrink-0 text-fg-muted">
              {t("top_figures", { qty: row.qty, total: shekelsText(row.total_agorot) })}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const APP_KEYS = new Map([["wa", "whatsapp"], ["ig", "instagram"], ["fb", "facebook"]]);

/** MEH-4575: the month's site orders by way in. Shown once at least one came
 * through a known way (else every order is «אחר», which says nothing); a way
 * with no orders is left out, «אחר» stays for the rest.
 * @param {{ data: import("@/lib/order-month").OrdersMonth }} props */
function ChannelCounts({ data }) {
  const t = useTranslations("dashboard.producer.orders.month");
  // The app names already in the messages (messages-hygiene: no copied strings).
  const tApp = useTranslations("dashboard.producer.custom_questions.live_channel");
  const label = (key) => {
    const app = APP_KEYS.get(key);
    return app ? tApp(app) : t(`channel_${key}`);
  };
  const counts = data.channels ?? {};
  const rows = ORDER_CHANNELS.filter((key) => (counts[key] ?? 0) > 0);
  if (rows.length === 0) return null;
  if ((counts.other ?? 0) > 0) rows.push("other");
  return (
    <div className="space-y-1" data-testid="orders-month-channels">
      <Heading level={3} size={4}>{t("channels_title")}</Heading>
      <ul className="space-y-1 text-sm text-text">
        {rows.map((key) => (
          <li key={key} data-testid={`orders-month-channel-${key}`}>
            {t("channel_count", { label: label(key), count: counts[key] })}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** @param {{ shown: import("@/lib/order-month").OrdersMonth | null, failed: boolean, retry: () => void }} props */
function MonthBody({ shown, failed, retry }) {
  const t = useTranslations("dashboard.producer.orders.month");
  const tOrders = useTranslations("dashboard.producer.orders");
  if (failed) {
    return (
      <div className="space-y-2" data-testid="orders-month-error">
        <InlineMessage>{tOrders("load_error")}</InlineMessage>
        <Button variant="outlined" size="sm" onClick={retry}>{tOrders("retry")}</Button>
      </div>
    );
  }
  if (shown === null) return <SkeletonBlock watch className="h-16 w-full" data-testid="orders-month-loading" />;
  // A month with only cancelled orders shows its figures: «no orders» would
  // contradict the cancelled line.
  if (shown.orders === 0 && shown.payments.length === 0 && !shown.cancelled_by_business) {
    return <p className="text-sm text-fg-muted" data-testid="orders-month-empty">{t("empty")}</p>;
  }
  return (
    <>
      <MonthFacts data={shown} />
      <TopProducts data={shown} />
      <ChannelCounts data={shown} />
    </>
  );
}

/** @param {{ filesOnly?: boolean }} props `filesOnly`: no product orders to
 * sum up. The card is then the orders file alone, and only for a business that
 * had a group-buy join or a bag (the server says so); else nothing shows. */
export default function OrderMonthCard({ filesOnly = false }) {
  const t = useTranslations("dashboard.producer.orders.month");
  const locale = useLocale();
  const current = useIsraelToday().slice(0, MONTH_CHARS);
  const [back, setBack] = useState(0);
  const [data, setData] = useState(/** @type {import("@/lib/order-month").OrdersMonth | null} */ (null));
  const [failed, setFailed] = useState(/** @type {string | null} */ (null));
  const [attempt, setAttempt] = useState(0);
  const month = shiftMonth(current, -back);

  // A payment or a change saved on the board reads the month again, so the
  // accountant's file has today's deposit without a reload (spec 74).
  useEffect(() => {
    const again = () => setAttempt((n) => n + 1);
    window.addEventListener(ORDERS_CHANGED_EVENT, again);
    return () => window.removeEventListener(ORDERS_CHANGED_EVENT, again);
  }, []);

  useEffect(() => {
    let live = true;
    loadMonth(month)
      .then((got) => live && setData(got))
      .catch(() => live && setFailed(month));
    return () => {
      live = false;
    };
  }, [month, attempt]);

  // Never another month's numbers under this month's name (review, MEH-3962).
  const shown = data?.month === month ? data : null;
  if (data === null && failed === null) return null; // first load: the card appears with its numbers
  if (filesOnly && !data?.has_reservations) return null;
  const monthName = formatDate(`${month}-01`, locale, "monthYear");
  const sub = shown?.orders
    ? t("fold_sub", { month: monthName, count: shown.orders, total: shekelsText(shown.total_agorot) })
    : monthName;
  return (
    <DisclosureRow
      look="box"
      testId="orders-month"
      summaryTestId="orders-month-open"
      icon={<ChartLineUp size={20} aria-hidden="true" className="shrink-0 text-primary" />}
      label={<Heading level={2} size={4}>{t(filesOnly ? "files.title" : "fold_title")}</Heading>}
      sub={filesOnly ? undefined : sub}
    >
      <div className="space-y-3 px-4 pb-4">
      {!filesOnly && (
        <div className="flex items-center gap-2 sm:max-w-xs">
          <PeriodStepper
            previousLabel={t("previous")}
            nextLabel={t("next")}
            onPrevious={() => setBack(back + 1)}
            onNext={back > 0 ? () => setBack(back - 1) : undefined}
            testId="orders-month-label"
          >
            {monthName}
          </PeriodStepper>
        </div>
      )}
      {!filesOnly && <MonthBody shown={shown} failed={failed === month} retry={() => { setFailed(null); setAttempt(attempt + 1); }} />}
      <OrderFiles month={month} current={current} alone={filesOnly} />
      </div>
    </DisclosureRow>
  );
}
