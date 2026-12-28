// @ts-check
"use client";

/**
 * Module:   WindowDays
 * Purpose:  The shared week of the hours editor as seven day rows. A closed
 *           row reads its hours in words («07:00–14:00 איסוף עצמי» or
 *           «סגור»); a tap opens it to the same window rows as before and a
 *           «הוספת שעות» for that day.
 * Does NOT: hold or save the rows (OrderWindowsCard), or show a pickup
 *           point's or a delivery zone's own hours (OrderWindowsCard's
 *           sections).
 * Related:  components/dashboard/orders/WindowRow.jsx · lib/hours.js (DAY_KEYS)
 * History:  MEH-4467 (dashboard mobile redesign, screen 1: five selects a
 *           row made a week a wall of selects at 390)
 */

import { Fragment, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown, Plus } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import RowList from "@/components/ui/RowList";
import { DAY_KEYS } from "@/lib/hours";
import WindowRow from "./WindowRow";

/** One window's hours, «07:00–14:00», isolated left to right: in the RTL
 * line a bare «07:00–14:00» reads as «14:00–07:00». @param {any} row */
const spanOf = (row) => <bdi dir="ltr">{`${row.start_time}–${row.end_time}`}</bdi>;

/**
 * What a closed day says: each window's hours, with the kind once when every
 * window of the day has the same kind, else after each window.
 * @param {any[]} rows @param {(kind: string) => string} kindLabel
 */
function daySummary(rows, kindLabel) {
  const oneKind = new Set(rows.map((row) => row.fulfilment)).size === 1;
  return (
    <>
      {rows.map((row, index) => (
        <Fragment key={`${row.start_time}-${index}`}>
          {index > 0 && ", "}
          {spanOf(row)}
          {!oneKind && ` ${kindLabel(row.fulfilment)}`}
        </Fragment>
      ))}
      {oneKind && ` ${kindLabel(rows[0].fulfilment)}`}
    </>
  );
}

/**
 * One day: its name and hours in words, and when open its windows.
 * @param {{ day: number, dayKey: string, mine: { row: any, index: number }[], isOpen: boolean,
 *   show: (day: number, on: boolean) => void, update: (index: number, row: any) => void,
 *   remove: (index: number) => void, onAdd: (weekday: number) => void, canAdd: boolean }} props
 */
function DayRow({ day, dayKey, mine, isOpen, show, update, remove, onAdd, canAdd }) {
  const tWin = useTranslations("dashboard.producer.orders.windows");
  const tDays = useTranslations("opening_hours.weekdays");
  const tHours = useTranslations("opening_hours");
  const kindLabel = (/** @type {string} */ kind) => tWin(kind === "delivery" ? "delivery" : "pickup");
  const any = mine.length > 0;
  return (
    <details open={isOpen} data-testid="order-window-day" className="group/day">
      <summary
        className="flex items-center gap-3 min-h-touch py-2 cursor-pointer list-none focus-ring rounded-sm [&::-webkit-details-marker]:hidden"
        onClick={(event) => {
          event.preventDefault();
          // Read the element, not state: find-in-page can open a <details> on its own.
          const details = /** @type {HTMLDetailsElement | null} */ (event.currentTarget.parentElement);
          show(day, !(details?.open ?? isOpen));
        }}
      >
        <span className="w-20 shrink-0 font-medium text-text">{tDays(dayKey)}</span>
        <span className={`flex-1 text-sm ${any ? "text-text" : "text-fg-muted"}`}>
          {any ? daySummary(mine.map(({ row }) => row), kindLabel) : tHours("closed_day")}
        </span>
        <CaretDown size={16} aria-hidden="true" className="shrink-0 text-fg-muted transition-transform group-open/day:rotate-180 motion-reduce:transition-none" />
      </summary>
      <ul className="space-y-3 pb-3 ps-2">
        {mine.map(({ row, index }) => (
          <WindowRow
            key={`${index}-${row.weekday}`}
            row={row}
            onChange={(next) => {
              update(index, next);
              // A window moved to another day opens that day, so it stays in view.
              if (next.weekday !== row.weekday) show(next.weekday, true);
            }}
            onRemove={() => remove(index)}
          />
        ))}
        {canAdd && (
          <li>
            <Button variant="ghost" size="sm" leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => onAdd(day)}>
              {tWin("add")}
            </Button>
          </li>
        )}
      </ul>
    </details>
  );
}

/**
 * @param {{ rows: any[], isShared: (row: any) => boolean, update: (index: number, row: any) => void,
 *   remove: (index: number) => void, onAdd: (weekday: number) => void, canAdd: boolean }} props
 */
export default function WindowDays({ rows, isShared, update, remove, onAdd, canAdd }) {
  const [open, setOpen] = useState(() => /** @type {Set<number>} */ (new Set()));
  const show = (/** @type {number} */ day, /** @type {boolean} */ on) =>
    setOpen((old) => {
      const next = new Set(old);
      if (on) next.add(day);
      else next.delete(day);
      return next;
    });
  const indexed = rows.map((row, index) => ({ row, index })).filter(({ row }) => isShared(row));
  return (
    <RowList edge="lines">
      {DAY_KEYS.map((dayKey, day) => (
        <li key={dayKey}>
          <DayRow
            day={day}
            dayKey={dayKey}
            mine={indexed.filter(({ row }) => row.weekday === day)}
            isOpen={open.has(day)}
            show={show}
            update={update}
            remove={remove}
            onAdd={onAdd}
            canAdd={canAdd}
          />
        </li>
      ))}
    </RowList>
  );
}
