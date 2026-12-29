// @ts-check
"use client";

/**
 * Module:   DaySheetClient
 * Purpose:  The day sheet's screen: reads the accepted orders and the week's
 *           pack counts, picks the day from `?d=`, and lets the owner switch
 *           between days that have orders and print the page.
 * Touches:  GET /producers/me/product-orders (confirmed, ready — via
 *           loadAcceptedOrders) · GET /producers/me/orders/prep.
 *           MEH-4232: one place's list also carries HandoverLinkCard (owner only).
 * Does NOT: group or sort the orders (lib/order-day.js) or draw them
 *           (components/dashboard/orders/OrderDaySheet.jsx).
 * History:  MEH-4201 (creation; delivery days stage 3b)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Printer } from "@phosphor-icons/react";

import BackLink from "@/components/ui/BackLink";
import SeedMark from "@/components/brand/SeedMark";
import Button from "@/components/ui/Button";
import ListLoadError from "@/components/ui/ListLoadError";
import { TEMPLATE_WIDTH } from "@/components/ui/DashboardPage";
import PageTitle from "@/components/ui/PageTitle";
import { SkeletonList } from "@/components/Skeleton";
import { isolate } from "@/lib/bidi";
import { placeOnce } from "@/lib/pickup-point-name"; // MEH-4467
import { MARKET } from "@/lib/site-region"; // MEH-4443
import OrderDaySheet from "@/components/dashboard/orders/OrderDaySheet";
import HandoverLinkCard from "@/components/dashboard/orders/HandoverLinkCard";
import Link from "@/components/ui/Link";
import { useRouter } from "@/i18n/navigation";
import { loadAcceptedOrders } from "@/lib/product-orders";
import { loadPrepList, prepDayName } from "@/lib/daily-stock-owner";
import { useAuth } from "@/lib/auth-context";
import { handoverListOf } from "@/lib/order-handover";
import { dayGroupScope, dayPlace, dayPlaceQuery, filterToGroup, groupDay, onlyPlace, orderDays, packLinesOf, placeCount } from "@/lib/order-day";
import useIsraelToday from "@/lib/use-israel-today";
import { hasToolLines } from "@/components/dashboard/orders/PrepToolLines"; // MEH-4462

const ORDERS_PATH = "/producer/dashboard/orders";
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day ("2026-13-45" is not). */
function isDay(/** @type {string} */ value) {
  if (!DAY_RE.test(value)) return false;
  const [year, month, dayOfMonth] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, dayOfMonth));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === dayOfMonth;
}

/** Both reads; the pack counts may fail on their own without hiding the orders. */
function useDayData() {
  const [state, setState] = useState(/** @type {{ orders: any[] | null, prep: any[] | null, failed: boolean, prepFailed: boolean }} */ ({ orders: null, prep: null, failed: false, prepFailed: false }));
  const live = useRef(false);
  const read = useCallback(async () => {
    const [orders, prep] = await Promise.allSettled([loadAcceptedOrders(), loadPrepList()]);
    if (!live.current) return;
    // A second read that fails keeps what the first one brought: «נסו שוב» on
    // the pack counts must not take the orders off the screen.
    setState((old) => ({
      orders: orders.status === "fulfilled" ? orders.value : old.orders,
      prep: prep.status === "fulfilled" ? prep.value : old.prep,
      failed: orders.status === "rejected" && !old.orders,
      prepFailed: prep.status === "rejected" && !old.prep,
    }));
  }, []);
  useEffect(() => {
    live.current = true;
    read();
    return () => {
      live.current = false;
    };
  }, [read]);
  return { ...state, retry: read };
}

/** @param {{ days: string[], day: string, placeQuery?: string }} props */
function DayChips({ days, day, placeQuery = "" }) {
  const t = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  const router = useRouter();
  if (days.length < 2) return null;
  return (
    <div role="group" aria-label={t("prep.days")} className="flex flex-wrap gap-2 print:hidden">
      {days.map((d) => (
        <Button
          key={d}
          size="sm"
          variant={d === day ? "primary" : "outlined"}
          aria-pressed={d === day}
          onClick={() => router.replace(`${ORDERS_PATH}/day?d=${d}${placeQuery}`, { scroll: false })}
          data-testid="order-day-chip"
        >
          {prepDayName(d, locale, t)}
        </Button>
      ))}
    </div>
  );
}

export default function DaySheetClient() {
  const t = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  const today = useIsraelToday();
  const search = useSearchParams();
  const asked = search.get("d") ?? "";
  // MEH-4232: parse one named scope, and treat malformed scopes as empty.
  const scope = dayPlace(search);
  const filtered = scope.kind !== "all";
  const placeLabel = scope.kind === "point" || scope.kind === "zone"
    ? scope.label
    : scope.kind === "scope" ? t(scope.key === "pickup-unlabelled" ? "day.pickups" : "day.deliveries") : null;
  const placeQuery = dayPlaceQuery(scope);
  const { orders, prep, failed, prepFailed, retry } = useDayData();
  // MEH-4462: a day with only a group buy or bags is a working day too.
  const toolDays = (prep ?? []).filter((d) => hasToolLines({ day: d }) && d.day >= today).map((d) => d.day);
  const days = orders ? [...new Set([...orderDays(orders, today), ...toolDays])].sort() : [];
  const day = isDay(asked) ? asked : (days[0] ?? today);
  const whole = orders ? groupDay(orders, day) : null;
  const groups = whole ? filterToGroup(whole, scope) : null;
  // A place's own list packs from its own orders; the server's counts, group
  // buys and bags are the whole day's, so they stay out of it.
  const prepDay = prep && !filtered ? prep.find((d) => d.day === day) : null;
  const packLines = filtered ? (groups ? packLinesOf(groups) : null) : prep ? (prepDay?.lines ?? []) : null;
  const withTools = hasToolLines({ day: prepDay });
  const dayHref = `${ORDERS_PATH}/day?d=${day}`;
  const canSplit = Boolean(whole) && !filtered && placeCount(whole) > 1;
  const pointHref = canSplit ? (/** @type {string} */ label) => `${dayHref}${dayPlaceQuery(dayGroupScope("point", label))}` : null;
  const zoneHref = canSplit ? (/** @type {string} */ label) => `${dayHref}${dayPlaceQuery(dayGroupScope("zone", label))}` : null;
  // MEH-4232: one list can be sent to whoever hands it over. The owner only:
  // the link opens buyers' details without an account, and the route refuses staff.
  const { user } = useAuth();
  // MEH-4467: a day with one place hands that place's list over as it is.
  const listScope = !filtered && whole ? onlyPlace(whole) : scope;
  const handover = groups && groups.count > 0 && listScope && user?.role === "producer" ? handoverListOf(day, listScope) : null;
  const hasWork = Boolean(groups && (groups.count > 0 || withTools));
  return (
    <div className={`${TEMPLATE_WIDTH.day} mx-auto px-4 py-10 print:p-0 space-y-4`} data-testid="order-day-page">
      {/* MEH-4299: A4 with a 12mm margin; the brand green prints as shown;
          the phone-nav padding on body is zeroed (as qr-card, MEH-3557). */}
      <style>
        {`@media print { @page { size: A4; margin: 12mm; } body { padding-bottom: 0 !important; min-height: 0 !important; } [data-testid="order-day-page"] { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}
      </style>
      <div className="print:hidden">
        <BackLink href={ORDERS_PATH} label={t("day.back")} />
      </div>
      {/* MEH-4299: paper only — the mark and the domain at the head of the sheet. */}
      <p className="hidden print:flex items-center gap-2 text-sm text-fg-muted" dir="ltr" data-testid="order-day-brand">
        <SeedMark size={24} />
        <span>{MARKET.siteDomain}</span>
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3 print:border-b-2 print:border-primary print:pb-3">
        <div>
          {/* The same title as every owner page; on paper it stays large and green. */}
          <PageTitle kind="tool" className="print:text-3xl print:!text-primary">
            {t("day.title", { day: prepDayName(day, locale, t) })}
          </PageTitle>
          {groups && groups.count > 0 && <p className="text-sm text-fg-muted" data-testid="order-day-count">{t("day.count", { count: groups.count })}</p>}
        </div>
        {hasWork && (
          <Button variant="outlined" size="sm" className="print:hidden" onClick={() => window.print()} data-testid="order-day-print">
            <Printer size={18} aria-hidden="true" />
            {t("day.print")}
          </Button>
        )}
      </div>
      {scope.kind !== "invalid" && <DayChips days={days} day={day} placeQuery={placeQuery} />}
      {filtered && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-text" data-testid="order-day-filtered">
          {placeLabel && <span className="font-semibold">{t("day.only_shown", { label: isolate(placeOnce(placeLabel)) })}</span>}
          <Link href={dayHref} className="inline-flex items-center min-h-touch font-semibold print:hidden" data-testid="order-day-show-all">
            {t("day.show_all")}
          </Link>
        </p>
      )}
      {handover && <HandoverLinkCard key={JSON.stringify(handover)} list={handover} />}
      {!orders && !failed && <SkeletonList />}
      {failed && (
        <ListLoadError inline message={t("day.load_error")} onRetry={retry} testId="order-day-failed" />
      )}
      {groups && !hasWork && <p className="text-fg-muted" data-testid="order-day-empty">{t("day.empty")}</p>}
      {hasWork && groups && <OrderDaySheet groups={groups} packLines={packLines} packFailed={!filtered && prepFailed} onPackRetry={retry} packTools={prepDay} pointHref={pointHref} zoneHref={zoneHref} />}
    </div>
  );
}
