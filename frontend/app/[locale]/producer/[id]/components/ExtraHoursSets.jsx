// @ts-check
"use client";

/**
 * Module:   ExtraHoursSets
 * Purpose:  «שעות נוספות» on the business page (MEH-4563): one card per
 *           service inside the «שעות» section, its name with «פתוח עכשיו»
 *           while it is open, then «פתוח 24 שעות, כל השבוע» or its week.
 * Does NOT: change the business's own status in the header (ProducerHeader),
 *           which stays the business's: a fridge open at night does not make
 *           the nursery open.
 * Related:  OrderWindowStrip.jsx `ProducerHoursSection` (mounts it, same card
 *           classes as its sets); lib/extra-hours.js (open-now, vacation).
 * History:  MEH-4563 (creation).
 */

import { Fragment } from "react";
import { Clock } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { extraHoursOf, openExtraService } from "@/lib/extra-hours";
import { ORDER_DAY_KEYS, getOrderWindowRanges } from "@/lib/order-window-status";
import { humanTime } from "@/lib/time-format";
import { useNow } from "@/lib/use-israel-today";

const DAY_LABEL_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** @param {{ hours: any }} props */
function WeekRows({ hours }) {
  const tDays = useTranslations("producer.detail.order_window.days");
  return getOrderWindowRanges(hours).map((row) => (
    <div key={ORDER_DAY_KEYS[row.fromDay]} className="flex justify-between gap-4 py-1.5 text-sm text-fg-muted">
      <span className="shrink-0">
        {row.fromDay === row.toDay
          ? tDays(DAY_LABEL_KEYS[row.fromDay])
          : `${tDays(DAY_LABEL_KEYS[row.fromDay])}–${tDays(DAY_LABEL_KEYS[row.toDay])}`}
      </span>
      {/* Numerals keep their reading order on the RTL page. rtl-ok */}
      <span dir="ltr" className="text-end">
        {row.ranges.map((r, i) => (
          <Fragment key={`${r.open}-${r.close}`}>
            <span className="whitespace-nowrap">
              {humanTime(r.open)}–{humanTime(r.close)}
            </span>
            {i < row.ranges.length - 1 ? ", " : ""}
          </Fragment>
        ))}
      </span>
    </div>
  ));
}

/**
 * Every service of `producer.extra_hours`, or nothing.
 * @param {{ producer: any }} props
 */
export default function ExtraHoursSets({ producer }) {
  const t = useTranslations("producer.extra_hours");
  const tOpen = useTranslations("opening_hours");
  // The render moment, not the mount: the status is in the server HTML and
  // only its text can change on hydration (lib/use-israel-today.js).
  const now = useNow();
  const items = extraHoursOf(producer);
  if (items.length === 0) return null;
  const open = openExtraService(producer, now);

  return items.map((item) => (
    <div key={item.kind} data-testid="hours-set" data-set="extra" data-kind={item.kind}>
      <div className="border border-border rounded-md bg-surface overflow-hidden">
        <h3 className="flex flex-wrap items-center gap-2 border-b border-border px-3.5 py-2.5 text-sm font-semibold text-text">
          <Clock size={16} className="shrink-0 text-primary-dark" aria-hidden="true" />
          {t(`kinds.${item.kind}`)}
          {open?.kind === item.kind && (
            <span className="text-xs font-semibold text-primary" data-testid="extra-hours-open-now">
              {tOpen("open_now")}
            </span>
          )}
        </h3>
        <div className="px-3.5 py-2">
          {item.always_open ? (
            <p className="py-1.5 text-sm text-fg-muted" data-testid="extra-hours-always-open-line">
              {t("always_open")}
            </p>
          ) : (
            <WeekRows hours={item.hours} />
          )}
        </div>
      </div>
    </div>
  ));
}
