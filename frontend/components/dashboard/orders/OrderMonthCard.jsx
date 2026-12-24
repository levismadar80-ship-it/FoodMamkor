// @ts-check
"use client";

/**
 * Module:   OrderMonthCard
 * Purpose:  «סיכום החודש» on the owner's orders tab: one month's orders, what
 *           they come to, what was received, the cost and what is left, with
 *           the month's payments as a CSV for the accountant.
 * Touches:  GET /producers/me/product-orders/month via lib/order-month.js.
 * Does NOT: show to order staff (the page mounts it for the owner only, and
 *           the route refuses staff: the cost is hers), or issue a receipt.
 * Related:  components/dashboard/orders/OrderCustomersCard.jsx (the same card
 *           shape and CSV), backend/app/services/product_order_month_report.py
 * History:  MEH-3962 (creation, 09/12/2026) · MEH-4572 (מה נמכר הכי הרבה, 10/12/2026) ·
 *           MEH-4575 (מאיפה הגיעו ההזמנות) · MEH-3180 (הזמנות שבית העסק ביטל)
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DownloadSimple } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { SkeletonBlock } from "@/components/Skeleton";
import { formatDate } from "@/lib/format-date";
import { downloadCsv } from "@/lib/order-customers";
import { loadMonth, paymentsCsv, shiftMonth } from "@/lib/order-month";
import { ORDERS_CHANGED_EVENT, shekelsText } from "@/lib/product-orders";
import useIsraelToday from "@/lib/use-israel-today";

const MONTH_CHARS = 7; // "2026-12" out of "2026-12-09"

/** @param {{ data: import("@/lib/order-month").OrdersMonth }} props */
function MonthFacts({ data }) {
  const t = useTranslations("dashboard.producer.orders.month");
  const facts = [
    ["orders", t("orders", { count: data.orders })],
    ["total", t("total", { total: shekelsText(data.total_agorot) })],
    ["received", t("received", { total: shekelsText(data.received_agorot) })],
  ];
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

const PERCENT = 100;

/** MEH-3180: orders the business accepted and then cancelled. None → no line;
 * the server sends no numbers while the line is switched off.
 * @param {{ data: import("@/lib/order-month").OrdersMonth }} props */
function CancelledLine({ data }) {
  const t = useTranslations("dashboard.producer.orders.month");
  const cancelled = data.cancelled_by_business ?? 0;
  const accepted = data.accepted_orders ?? 0;
  if (cancelled === 0 || accepted === 0) return null;
  const percent = Math.round((cancelled / accepted) * PERCENT);
  return (
    <p className="text-sm text-text" data-testid="orders-month-cancelled">
      {t("cancelled", { cancelled, accepted, percent })}
    </p>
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

const KNOWN_CHANNELS = ["qr", "wa", "ig", "fb"];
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
  const rows = KNOWN_CHANNELS.filter((key) => (counts[key] ?? 0) > 0);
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

/** @param {{ data: import("@/lib/order-month").OrdersMonth }} props */
function AccountantFile({ data }) {
  const t = useTranslations("dashboard.producer.orders.month");
  const tMethods = useTranslations("dashboard.producer.payment_info.methods");
  const tPay = useTranslations("dashboard.producer.orders.payments");
  const locale = useLocale();
  if (data.payments.length === 0) return null;
  const download = () =>
    downloadCsv(
      paymentsCsv(data.payments, {
        headers: [tPay("date"), t("csv.customer"), t("csv.order_day"), t("csv.method"), tPay("amount")],
        date: (iso) => formatDate(iso, locale),
        method: (key) => tMethods(key),
      }),
      `payments-${data.month}.csv`,
    );
  return (
    <div className="space-y-1">
      <Button
        variant="outlined"
        size="sm"
        onClick={download}
        leadingIcon={<DownloadSimple size={18} aria-hidden="true" />}
        data-testid="orders-month-csv"
      >
        {t("download")}
      </Button>
      <p className="text-xs text-fg-muted">{t("download_note")}</p>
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
  if (shown === null) return <SkeletonBlock className="h-16 w-full" data-testid="orders-month-loading" />;
  if (shown.orders === 0 && shown.payments.length === 0) {
    // «No orders» would contradict the line that says one was cancelled.
    if (shown.cancelled_by_business) return <CancelledLine data={shown} />;
    return <p className="text-sm text-fg-muted" data-testid="orders-month-empty">{t("empty")}</p>;
  }
  return (
    <>
      <MonthFacts data={shown} />
      <CancelledLine data={shown} />
      <TopProducts data={shown} />
      <ChannelCounts data={shown} />
      <AccountantFile data={shown} />
    </>
  );
}

export default function OrderMonthCard() {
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
  return (
    <section
      className="rounded-lg border border-border bg-surface p-4 space-y-3"
      aria-labelledby="orders-month-title"
      data-testid="orders-month"
    >
      <Heading level={2} size={4} id="orders-month-title">{t("title")}</Heading>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outlined" size="sm" onClick={() => setBack(back + 1)} data-testid="orders-month-prev">
          {t("previous")}
        </Button>
        <span className="font-semibold text-text" data-testid="orders-month-label">
          {formatDate(`${month}-01`, locale, "monthYear")}
        </span>
        {back > 0 && (
          <Button variant="outlined" size="sm" onClick={() => setBack(back - 1)} data-testid="orders-month-next">
            {t("next")}
          </Button>
        )}
      </div>
      <MonthBody shown={shown} failed={failed === month} retry={() => { setFailed(null); setAttempt(attempt + 1); }} />
    </section>
  );
}
