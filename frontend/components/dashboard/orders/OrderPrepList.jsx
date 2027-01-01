// @ts-check
"use client";

/**
 * Module:   OrderPrepList
 * Purpose:  «מה להכין» above the order lists: for each pickup day from today
 *           for a week, how many of each product and size to prepare —
 *           confirmed, and apart from it what still waits for her answer —
 *           with the day's limit when she set one («12 מתוך 20»).
 * Touches:  GET /producers/me/orders/prep (re-read whenever the orders change).
 * Does NOT: count the orders itself — the server does, on the Israel day, with
 *           the same statuses that hold stock (services/product_daily_stock.py).
 *           Renders nothing when the week has no order, group buy or bag.
 * Related:  lib/daily-stock-owner.js (the read), OrderProductsCard.jsx (the limits)
 * History:  MEH-3216 gaps (creation: today, confirmed, summed in the browser);
 *           daily stock (27/11/2026: a week of days from the server, waiting
 *           requests apart, limits, sizes); MEH-4201 (a link to the day's
 *           whole sheet, orders/day); MEH-4462 (the day's group buys and
 *           surprise bags under the products, PrepToolLines.jsx); MEH-4296
 *           («נגמר» on a product's first row, PrepSoldOut.jsx); 01/01/2027
 *           (by the hour it is needed, not by name and kind: prepByHour)
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { addOnsText, isPrepDone, loadPrepList, markable, prepByHour, prepDayName, savePrepDone, withPrepDone } from "@/lib/daily-stock-owner";
import { soldOutForDay } from "@/lib/product-orders"; // MEH-4875
import { orderLineName } from "@/lib/product-variants";
import useWeighedLine from "@/lib/use-weighed-line";  // MEH-3962
import { showErrorToast } from "@/lib/errors";
import { isolate } from "@/lib/bidi";  // MEH-3978
import { Link } from "@/i18n/navigation";  // MEH-4201
import { PrepToolLine } from "./PrepToolLines"; // MEH-4462
import WhatsThis from "@/components/WhatsThis"; // MEH-4462
import PrepDone, { PrepAdded } from "./PrepDone"; // MEH-4821
import PrepSoldOut, { SoldOutResult } from "./PrepSoldOut"; // MEH-4296

/** @param {{ line: any, soldOut?: import("react").ReactNode, onMark: (item: any, qty: number) => void }} props */
function PrepLine({ line, soldOut = null, onMark }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  const weighed = useWeighedLine();
  const total = line.confirmed + line.waiting;
  return (
    <li className="flex flex-wrap items-center gap-x-3" data-testid="orders-prep-line">
      <PrepDone item={line} name={orderLineName(line)} onMark={onMark} />
      <div className="flex min-w-0 flex-1 basis-28 flex-wrap items-baseline justify-between gap-x-3">
        <span className={isPrepDone(line) ? "text-fg-muted line-through" : "text-text"}>
          {weighed({ price_unit: line.price_unit, qty: total, name: isolate(orderLineName(line)) }) ?? t("line", { count: total, name: isolate(orderLineName(line)) })}
          {line.all && <span className="text-fg-muted"> {t("all_kinds")}</span>}
          {addOnsText(line, "all") && (
            <span className="block text-xs text-fg-muted" data-testid="orders-prep-add-ons">{addOnsText(line, "all")}</span>
          )}
          <PrepAdded item={line} />
        </span>
        <span className="text-xs text-fg-muted">
          {line.waiting > 0 && t("waiting", { count: line.waiting })}
          {line.waiting > 0 && typeof line.limit === "number" && " · "}
          {typeof line.limit === "number" && t("of_limit", { limit: line.limit })}
        </span>
      </div>
      {/* MEH-4296: «נגמר במלאי» at the row's end, the same place on every row. */}
      {soldOut}
    </li>
  );
}

/** @param {{ onRetry: () => void }} props */
function PrepFailed({ onRetry }) {
  const t = useTranslations("dashboard.producer.orders");
  return (
    <div className="space-y-2" data-testid="orders-prep-failed">
      <InlineMessage tone="error">{t("prep.load_error")}</InlineMessage>
      <Button type="button" variant="outlined" size="sm" onClick={onRetry} data-testid="orders-prep-retry">
        {t("retry")}
      </Button>
    </div>
  );
}

/** The rows that carry «נגמר»: a product's first row (sizes share one product). */
function firstRows(/** @type {any[]} */ rows) {
  const seen = new Set();
  return new Set(rows.filter((line) => {
    if (!line.product_id || line.all || seen.has(line.product_id)) return false;
    seen.add(line.product_id);
    return true;
  }));
}

/** @param {{ orders: any[], initial?: { orders: any[], days: any[] } | null, onChanged?: (order: any) => void }} props
 * orders: the page's list, read again when it changes. initial: the prep list
 * the page read together with those orders, so nothing is read twice. */
export default function OrderPrepList({ orders, initial = null, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  const tWhat = useTranslations("whats_this"); // MEH-4462
  const tOrders = useTranslations("dashboard.producer.orders");
  const tError = useTranslations("error");
  const locale = useLocale();
  const [days, setDays] = useState(/** @type {any[] | null} */ (initial?.days ?? null));
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // MEH-4296: what «נגמר» did, kept here: its row may be gone after the re-read.
  const [soldOut, setSoldOut] = useState(/** @type {{ result: any, name: string, dayName: string, productId: string, day: string } | null} */ (null));
  const known = attempt === 0 && initial?.orders === orders;
  useEffect(() => {
    if (known) return undefined;
    let live = true;
    loadPrepList()
      .then((rows) => {
        if (!live) return;
        setFailed(false);
        setDays(rows);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [orders, attempt, known]);
  // MEH-4875: she spoke to a buyer who asked for it; the product comes off that one order.
  async function takeOff(/** @type {any} */ order) {
    if (!soldOut) return;
    const next = await soldOutForDay(soldOut.productId, soldOut.day, order.id);
    if (next.changed.length + next.closed.length + next.skipped === 0) {
      // It moved elsewhere, or an answer was lost: say so, and read the list again.
      setAttempt((n) => n + 1);
      throw new Error("sold_out_nothing_changed");
    }
    [...next.changed, ...next.closed].forEach((/** @type {any} */ one) => onChanged?.(one));
    // She may have marked another product meanwhile: its result is not this one's.
    setSoldOut((now) => (now?.productId !== soldOut.productId || now.day !== soldOut.day) ? now : {
      ...now,
      result: {
        ...now.result,
        changed: [...now.result.changed, ...next.changed],
        closed: [...now.result.closed, ...next.closed],
        skipped: now.result.skipped + next.skipped,
        asked: now.result.asked.filter((/** @type {any} */ one) => one.id !== order.id),
      },
    });
  }
  const soldOutBox = (
    <div aria-live="polite">
      {soldOut && <SoldOutResult done={soldOut} onTakeOff={takeOff} onClose={() => setSoldOut(null)} />}
    </div>
  );
  // A failed refresh hides stale prep rows, not a completed sold-out receipt.
  if (failed) return (
    <>
      <PrepFailed onRetry={() => setAttempt((n) => n + 1)} />
      {soldOut && soldOutBox}
    </>
  );
  if (!days || days.length === 0) return soldOut ? soldOutBox : null;
  const day = days.find((d) => d.day === picked) ?? days[0];
  const dayName = prepDayName(day.day, locale, tOrders);
  const rows = markable(day);
  const ready = rows.filter(isPrepDone).length;
  // Shown at once; a mark that was not saved goes back, and says so.
  async function mark(/** @type {any} */ item, /** @type {number} */ qty) {
    const put = (/** @type {number} */ done) => setDays((now) => now && withPrepDone(now, day.day, item.key, done));
    put(qty);
    try {
      await savePrepDone(day.day, item.key, qty);
    } catch (err) {
      put(item.done);
      showErrorToast(err, tError);
    }
  }
  const dated = [...(day.lines ?? []), ...(day.group_buys ?? []), ...(day.bags ?? [])].some((item) => item.next_at !== undefined);
  return (
    <Card as="details" open className="group space-y-3" data-testid="orders-prep">
      <summary className="cursor-pointer list-none min-h-touch flex items-center justify-between gap-3 focus-ring rounded-sm [&::-webkit-details-marker]:hidden">
        <Heading level={2} variant="sans" id="orders-prep-title" className="font-bold text-lg text-text">{t("title")}</Heading>
        {ready > 0 && <span className="text-sm text-fg-muted" data-testid="orders-prep-progress">{t("progress", { done: ready, total: rows.length })}</span>}
      </summary>
      {/* MEH-4462 (Sapir 8/12): what the list sums up, for an owner who
          doesn't know the words «קבוצת רכישה» / «סל הפתעה». */}
      <WhatsThis content={tWhat("prep_list")} testId="whats-this-prep-list" className="!-mt-2" />
      {days.length > 1 && (
        <div role="group" aria-label={t("days")} className="-m-1 flex gap-2 overflow-x-auto snap-x scroll-px-1 p-1 scrollbar-hide sm:flex-wrap sm:overflow-visible">
          {days.map((d) => (
            <Button
              key={d.day}
              size="sm"
              className="shrink-0 snap-start"
              variant={d.day === day.day ? "primary" : "outlined"}
              aria-pressed={d.day === day.day}
              onClick={() => setPicked(d.day)}
              data-testid="orders-prep-day"
            >
              {prepDayName(d.day, locale, tOrders)}
            </Button>
          ))}
        </div>
      )}
      {days.length === 1 && <p className="text-sm text-fg-muted">{dayName}</p>}
      {soldOutBox}
      {prepByHour(day).map(({ at, items }) => (
        <div key={at ?? "over"} className="max-w-xl border-t border-border-subtle pt-2" data-testid="orders-prep-hour">
          {/* Only what has an hour, or had one: an older answer of the server has none. */}
          {(at || dated) && <Heading level={3} variant="sans" className="text-sm font-bold text-primary">{at ? t("from_hour", { time: isolate(at) }) : t("over")}</Heading>}
          <ul className="text-sm space-y-1">
            {items.map(({ kind, rows }) => {
              if (kind !== "product") return <PrepToolLine key={`${kind}-${rows[0].id}`} kind={kind} item={rows[0]} onMark={mark} />;
              const first = firstRows(rows);
              return rows.map((line) => (
                <PrepLine
                  key={`${line.product_id}-${line.variant_id}-${line.name}-${line.price_unit}`}
                  line={line}
                  onMark={mark}
                  soldOut={first.has(line) && (
                    <PrepSoldOut
                      key={day.day}
                      productId={line.product_id}
                      name={line.name}
                      day={day.day}
                      dayName={dayName}
                      onDone={(/** @type {any} */ result) => {
                        [...result.changed, ...result.closed].forEach((/** @type {any} */ order) => onChanged?.(order));
                        setSoldOut({ result, name: line.name, dayName, productId: line.product_id, day: day.day });
                      }}
                    />
                  )}
                />
              ));
            })}
          </ul>
        </div>
      ))}
      {/* MEH-4201: the whole day — by place, the deliveries, to print. */}
      <Link
        href={`/producer/dashboard/orders/day?d=${day.day}`}
        className="inline-flex items-center min-h-touch text-sm font-semibold text-primary hover:underline focus-ring rounded-sm"
        data-testid="orders-prep-day-link"
      >
        {t("day_link", { day: dayName })}
      </Link>
    </Card>
  );
}
