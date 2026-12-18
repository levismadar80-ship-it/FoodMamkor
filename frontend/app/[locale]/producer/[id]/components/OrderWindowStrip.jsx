// @ts-check
"use client";

/**
 * Module:   OrderWindowStrip
 * Purpose:  The headed, contained Info block that lists WHEN this business
 *           accepts orders — days and hours, read from `order_window`.
 * Does NOT: render any status colour or any open/closed verdict — the page's
 *           single status lives in ProducerHeader.jsx and only there
 *           (MEH-1334 / MEH-1546). It also never says anything about what the
 *           business will DO with a message: that claim is unobservable to us
 *           and is forbidden by BRAND.md §7 / ADR-031 (see MEH-1652 below).
 * Related:  frontend/lib/order-window-status.js (getOrderWindowStatus +
 *           getOrderWindowRanges — read-only here),
 *           components/ProducerHeader.jsx (the status branch this complements),
 *           components/OpeningHours.jsx (deleted in MEH-2810) (the card container this block matches).
 * History:  MEH-1546 — chunk 3/3 of the order-window feature.
 *           MEH-1691 — the default-export weekly strip was deleted. It restated
 *           the order window a second time, as an unheaded, uncontained line
 *           floating between the reviews block and "אודות". The window is now
 *           said exactly once as a STATUS, in ProducerHeader's derived meta-line
 *           (MEH-1305 A: "the day is said exactly once"). The filename is kept
 *           because ContactCard imports OrderWindowCtaNote from this path.
 *           That note ended "DO NOT re-add a weekly-schedule render here —
 *           relocating the schedule to a proper Info block is a separate,
 *           unmade decision."
 *           MEH-1875 — that decision is now made, and this is where it landed:
 *           OrderWindowScheduleBlock, a headed, contained Info block. It does
 *           NOT re-create what MEH-1691 removed — the deleted strip was an
 *           unheaded floating line that ALSO restated the current status. This
 *           one is schedule-only (no verdict, no status colour), so the page
 *           still says the status exactly once, in ProducerHeader.
 *           MEH-1652 — OrderWindowCtaNote was DELETED, along with its
 *           `producer.detail.order_window.cta_note` key in both bundles. It was
 *           the last renderer of "היא תמתין לבית העסק עד שההזמנות ייפתחו", the
 *           exact string BRAND.md §7 ("דיבור בשם בית העסק") forbids: its
 *           subject is the business and its verb is in the future, and the
 *           outbound channel is a `wa.me` deep link we never observe (ADR-031),
 *           so the claim was unfalsifiable by construction. Three rewordings
 *           had already failed on this one line (MEH-1546 → MEH-1600 →
 *           MEH-1649) because the defect was structural, not lexical. §7's
 *           sanctioned resolution for "nothing honest to say" is SILENCE —
 *           "הכפתור עומד בפני עצמו" — so the note is gone rather than reworded
 *           a fourth time. The schedule this block renders is the honest half
 *           of what that line was reaching for, and it survives untouched.
 *           MEH-1917 — the merged summary gained a second layer: the FULL week,
 *           one row per open day, behind a quiet disclosure, with today marked.
 *           The merged span ("ראשון–חמישי") is a compression that makes the
 *           reader work out where Wednesday falls; this offers the uncompressed
 *           list without spending the vertical space by default.
 *           DO NOT add a live open/closed status line here — MEH-1917 asked for
 *           one and it was NOT built, deliberately. The header already renders
 *           that exact sentence (lib/order-status.js:84-97 →
 *           `header.status.orders_closed` = "ההזמנות סגורות עכשיו · נפתחות …"),
 *           so a second one is the duplicate MEH-1691 deleted, not a new
 *           feature. The "Does NOT" clause above and its guard test in
 *           __tests__/OrderWindowScheduleBlock.test.jsx still hold; reversing
 *           them is Sapir's call, not a side effect of another ticket.
 *           MEH-2264 (MEH-1889 chunk B) — a third layer, "שעות מיוחדות": the
 *           owner's UPCOMING per-date overrides, listed under the weekly
 *           schedule with the date, the hours (or "not accepting orders"),
 *           and the display-only `note`. Past dates never render (ruling ג).
 *           Still schedule-only — the date list carries no verdict about NOW;
 *           the header's status already reads today's override. Clock-derived
 *           (which dates are still ahead), so it arrives after mount like the
 *           today-chip, and an override-only producer's block appears then.
 *           MEH-2803 — the page said its hours twice: this block under «מתי
 *           מקבלים הזמנות», then an unlabelled store-hours card under «הגעה
 *           ומיקום», nearly the same values in two formats. Now ONE «שעות»
 *           section (ProducerHoursSection below, Google Business Profile «More
 *           hours» pattern): the schedule block is the «מקבלים הזמנות» SET, the
 *           store hours the «פתוח למבקרים» set, and when both parse and match
 *           day by day there is ONE set, «הזמנות וביקור במקום». The subtitle row
 *           («הימים והשעות שבהם בית העסק מקבל הזמנות») restated the heading
 *           above it and is gone. Rendering inside each set is unchanged.
 */

import { Fragment, useMemo, useState } from "react";
import { CalendarCheck, CaretDown, Clock, Storefront } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import HoursText from "@/components/HoursText";
import { parseHours, resolveStoreHours, sameWeeklyHours } from "@/lib/hours";
import { humanTime } from "@/lib/time-format";

import {
  ORDER_DAY_KEYS,
  getOrderWindowRanges,
  getUpcomingSpecialDates,
  hasAnyOverride,
  israelNowParts,
  normalizeDayEntries,
} from "@/lib/order-window-status";
import SectionHeading from "@/components/ui/SectionHeading";
import { formatDate } from "@/lib/format-date";
import { useMountMoment } from "@/lib/use-client-store";
import Pressable from "@/components/ui/Pressable";
import { extraHoursOf, extraOpenAt } from "@/lib/extra-hours";
import { useNow } from "@/lib/use-israel-today";


/**
 * "21 בספטמבר" for an ISO date, in the page locale. Built from a UTC-noon
 * instant and formatted in Asia/Jerusalem, so neither the runner's zone nor the
 * IST/IDT offset can move the calendar day (`new Date("YYYY-MM-DD")` is UTC
 * midnight, which is still "yesterday" for the first hours of an Israel day).
 */
function formatSpecialDate(isoDate, locale) {
  return formatDate(isoDate, locale, "dayMonth");
}

// MEH-1875: index-aligned with lib/order-window-status.js ORDER_DAY_KEYS, so index 0 is
// Sunday on every axis. REUSES: components/DeliveryBlock.jsx:13 (same
// dayIndex → label-key mapping); the labels themselves are a separate, compact
// set ("ראשון") because "יום ראשון–יום חמישי" reads badly as a merged range.
const DAY_LABEL_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * "09:00–14:00, 16:00–19:00" — an en-dash inside a range, a comma between
 * ranges. REUSES: components/OpeningHours.jsx:36 (deleted in MEH-2810) (identical grammar, so the two
 * cards in the same visual family read the same way).
 *
 * Rendered as one `whitespace-nowrap` span PER RANGE rather than as a single
 * joined string, so a line break can only fall BETWEEN ranges — never inside
 * one. Measured at 375px with a merged label and three ranges: the joined-string
 * form broke at the en-dash and rendered "20:00–" above "22:00", which reads as
 * two separate times rather than one range.
 *
 * The comma rides INSIDE the span (it must never start a line) but the space
 * after it is emitted OUTSIDE, as the only break opportunity in the row. That
 * split is load-bearing, not styling: with the space inside the nowrap span the
 * whole list becomes one unbreakable token, and on `/en` at 375px — where
 * "Sunday–Thursday" is 109px against Hebrew's 76px — the row then overflowed its
 * card and `overflow-hidden` CLIPPED the third range out of sight. Measured
 * both ways; silently losing a range is worse than the break this exists to fix.
 */
function RangeList({ ranges }) {
  return ranges.map((r, i) => (
    <Fragment key={`${r.open}-${r.close}`}>
      <span className="whitespace-nowrap">
        {humanTime(r.open)}–{humanTime(r.close)}
        {i < ranges.length - 1 ? "," : ""}
      </span>
      {i < ranges.length - 1 ? " " : ""}
    </Fragment>
  ));
}


/**
 * Every OPEN day on its own row — the un-merged truth behind the summary.
 *
 * `getOrderWindowRanges` MERGES consecutive identical days ("ראשון–חמישי"),
 * which is the compression this layer exists to undo: a merged range makes the
 * reader locate a day inside a span instead of reading it off. So this iterates
 * ORDER_DAY_KEYS directly and never touches the merged output.
 */
function openDaysOf(orderWindow) {
  const out = [];
  for (let i = 0; i < ORDER_DAY_KEYS.length; i += 1) {
    const ranges = normalizeDayEntries(orderWindow?.[ORDER_DAY_KEYS[i]]);
    if (ranges.length > 0) out.push({ dayIndex: i, ranges });
  }
  return out;
}

/**
 * Special dates still ahead, by the browser's clock read on mount: empty on
 * the server and while hydrating (MEH-2264 after-mount rule; MEH-4467 a
 * store read instead of an effect that sets state).
 *
 * @param {Record<string, unknown> | null} specialHours
 */
function useUpcomingSpecialDates(specialHours) {
  const moment = useMountMoment();
  return useMemo(() => (moment ? getUpcomingSpecialDates(specialHours, moment) : []), [specialHours, moment]);
}

/**
 * MEH-1875 — the weekly order schedule, as a headed Info block.
 *
 * WHAT IT IS NOT: a status. There is no open/closed verdict and no status
 * colour here; the page's single status stays in ProducerHeader (MEH-1305 A /
 * MEH-1334). This block answers "which days and hours does this business take
 * orders?", which the header's one-line status cannot say and which had no
 * home at all between MEH-1691 and this ticket.
 *
 * SSR-safe with NO mounted guard, unlike OrderWindowCtaNote above: it renders
 * getOrderWindowRanges, which is clock-free (lib/order-window-status.js:218 — it reads
 * only the stored map, never `new Date()`). Verified in Phase 0. That is what
 * makes the block safe to render on the server pass, and it is the reason the
 * schedule and the status are two different components rather than one.
 *
 * `null` / `{}` / an all-malformed window → getOrderWindowRanges returns [] and
 * this returns null, so the block is absent from the DOM entirely — no empty
 * container, no heading, zero layout shift.
 */
export function OrderWindowScheduleBlock({
  orderWindow,
  specialHours = null,
  label = null,
  setKey = "orders",
  tidPrefix = null,
}) {
  // MEH-2803 option ב׳: the same card renders the «פתוח למבקרים» set too
  // (store hours converted to the order_window shape), so both sets share ONE
  // structure. Test ids keep their order-window names for the orders set and
  // take a visit-hours prefix for the visit set, so no id repeats on the page.
  // MEH-4563: a «שעות נוספות» set passes its own prefix (one per service), so
  // two scheduled services never share an id.
  const tid = (part) =>
    tidPrefix ? `${tidPrefix}-${part}` : setKey === "visit" ? `visit-hours-${part}` : `order-window-${part}`;
  const t = useTranslations("producer.detail.order_window");
  const tDays = useTranslations("producer.detail.order_window.days");
  const locale = useLocale();
  const [expanded, setExpanded] = useState(false);
  // MEH-2264: "which overrides are still ahead" is clock-derived — same
  // after-mount rule as todayIndex below. The server pass renders no special
  // list, and an override-only producer's block is therefore client-only.
  const upcoming = useUpcomingSpecialDates(specialHours);
  // MEH-1917: "which day is today" is clock-derived, so it must not run on the
  // server pass — the same reason ProducerHeader.jsx:118-120 gates its status.
  // Deliberately NOT a guard around the whole block: the schedule itself stays
  // SSR-rendered (it is clock-free) and only the highlight arrives after mount,
  // so the server string is unchanged and there is nothing to mismatch.
  // MEH-4467: from the mount moment (null on the server), not an effect.
  const mountMoment = useMountMoment();
  const todayIndex = mountMoment ? israelNowParts(mountMoment).dayIndex : -1;

  const rows = getOrderWindowRanges(orderWindow);
  const openDays = openDaysOf(orderWindow);
  // The disclosure is offered ONLY when the summary is actually hiding
  // something — i.e. some days merged. With no merging the summary IS the
  // per-day list, and a control labelled "כל השבוע" that reveals a verbatim
  // copy of the rows above it is noise wearing the costume of an affordance.
  const hasMergedRows = openDays.length > rows.length;
  if (rows.length === 0 && upcoming.length === 0) return null;

  return (
    // MEH-2803: one labelled SET inside ProducerHoursSection's «שעות» section —
    // the section owns the heading; this owns its label and its card.
    <div data-testid="hours-set" data-set={setKey}>
      {/* The Info-card container (same classes as components/OpeningHours.jsx (deleted in MEH-2810));
          since MEH-2809 both hours sets render through this one card. */}
      <div
        className="border border-border rounded-md bg-surface overflow-hidden"
        data-testid={tid("schedule")}
      >
        {/* MEH-2803 option ב׳: the label is the card's own header row, with a
            line icon, so it reads as part of the card it names. */}
        {label && <SetHeader label={label} setKey={setKey} />}
        {/* MEH-1917: the summary is REPLACED by the full week, not stacked above
            it. Caught by eye, not by a pin: the first build rendered both, so a
            Sun–Thu producer showed "ראשון–שלישי" and then ראשון, שני, שלישי
            again directly underneath — the same schedule twice in one card.
            Two layers means one at a time. */}
        {!expanded && (
        <div className="px-3.5 py-2">
          {rows.map((row) => (
            <div
              key={row.fromDay}
              className="flex justify-between gap-4 text-sm py-1.5 text-fg-muted"
              data-testid={tid("schedule-row")}
            >
              {/* shrink-0: the day label is the shorter side, so without it flex
                  steals width from it first and a merged "ראשון–חמישי" is the
                  thing that breaks. The times side is the one allowed to wrap. */}
              <span className="shrink-0">
                {row.fromDay === row.toDay
                  ? tDays(DAY_LABEL_KEYS[row.fromDay])
                  : `${tDays(DAY_LABEL_KEYS[row.fromDay])}–${tDays(DAY_LABEL_KEYS[row.toDay])}`}
              </span>
              {/* dir="ltr" so the numerals keep their reading order on the RTL
                  page — same treatment OpeningHours gives every time range.
                  text-end keeps the wrapped second line aligned with the first
                  instead of drifting to the middle of the row. */}
              <span dir="ltr" className="text-end">
                <RangeList ranges={row.ranges} />
              </span>
            </div>
          ))}
        </div>
        )}

        {/* MEH-1917 layer 2 — the full week, per day, behind a quiet disclosure.
            Yext/Mussi: a day-by-day list beats a compressed span, because a span
            makes the reader work out where Wednesday falls. The summary above
            stays as the fast answer; this is the precise one. */}
        {hasMergedRows && (
          <>
            <Pressable
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-controls={tid("week")}
              data-testid={tid("week-toggle")}
              // min-h-touch: measured at 41px with py-2.5 alone
              // (qa-meh1917-order-window.mjs P6 [deleted probe, docs/media-archive.md]), which is under the tap target.
              // The floor is explicit rather than tuned via padding so a future
              // font-size change cannot quietly drop it back under.
              className="flex min-h-touch w-full items-center justify-center gap-1 border-t border-border px-3.5 py-2.5 text-sm text-fg-muted transition hover:text-text focus-visible:ring-2 focus-visible:ring-primary"
            >
              {expanded ? t("hide_week") : t("show_week")}
              <CaretDown
                size={12}
                aria-hidden="true"
                className={`transition-transform ${expanded ? "rotate-180" : ""}`}
              />
            </Pressable>

            {expanded && (
              <div
                id={tid("week")}
                className="border-t border-border px-3.5 py-2"
                data-testid={tid("week")}
              >
                {openDays.map((day) => {
                  const isToday = day.dayIndex === todayIndex;
                  return (
                    <div
                      key={day.dayIndex}
                      className={`flex justify-between gap-4 py-1.5 text-sm ${
                        isToday ? "font-medium text-text" : "text-fg-muted"
                      }`}
                      data-testid={tid("week-row")}
                      data-day={day.dayIndex}
                      data-today={isToday ? "true" : undefined}
                    >
                      <span className="flex shrink-0 items-center gap-1.5">
                        {tDays(DAY_LABEL_KEYS[day.dayIndex])}
                        {isToday && (
                          <span
                            data-testid={tid("today-chip")}
                            className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs text-primary-dark"
                          >
                            {t("today")}
                          </span>
                        )}
                      </span>
                      {/* Split ranges stack rather than running on one line: a
                          day with a break is two separate windows, and comma-
                          joining them reads as one long one. */}
                      <span dir="ltr" className="flex flex-col items-end text-end">
                        {day.ranges.map((r) => (
                          <span key={`${r.open}-${r.close}`} className="whitespace-nowrap">
                            {humanTime(r.open)}–{humanTime(r.close)}
                          </span>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* MEH-2264 layer 3 — upcoming special dates. Rendered as a plain list
            under the weekly schedule: date + note on the start side, hours (or
            "not accepting orders") on the end side, same row grammar as above.
            No verdict, no status colour — ProducerHeader already reads today's
            override into the page's single status (MEH-1305 A). */}
        {upcoming.length > 0 && (
          <div
            className="border-t border-border px-3.5 py-2"
            data-testid={tid("special")}
          >
            <div className="py-1 text-sm font-medium text-text">{t("special_heading")}</div>
            {upcoming.map((d) => (
              <div
                key={d.date}
                className="flex justify-between gap-4 py-1.5 text-sm text-fg-muted"
                data-testid={tid("special-row")}
                data-date={d.date}
                data-closed={d.closed ? "true" : undefined}
              >
                <span className="flex shrink-0 flex-col">
                  <span>{formatSpecialDate(d.date, locale)}</span>
                  {d.note && <span className="text-xs">{d.note}</span>}
                  {d.asUsual && <span className="text-xs">{t("special_as_usual")}</span>}
                </span>
                {d.closed ? (
                  <span className="text-end">{t("special_closed")}</span>
                ) : (
                  // dir="ltr" keeps the numerals in reading order on the RTL
                  // page; text-end then aligns them to the row's END edge —
                  // the same pair the weekly rows above use. rtl-ok
                  <span dir="ltr" className="text-end">
                    <RangeList ranges={d.ranges} />
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** MEH-2803 option ב׳ — a set's label as the first row INSIDE its card. */
function SetHeader({ label, setKey }) {
  const Icon = setKey === "visit" ? Storefront : setKey === "extra" ? Clock : CalendarCheck;
  return (
    <h3
      data-testid="hours-set-label"
      className="flex items-center gap-2 border-b border-border px-3.5 py-2.5 text-sm font-semibold text-text"
    >
      <Icon size={16} className="shrink-0 text-primary-dark" aria-hidden="true" />
      {label}
    </h3>
  );
}

/**
 * Design pass 09/12 — the two weekly sets as one table: a row for every day
 * either set is open, Sunday first; a column per set; «סגור» where a set has
 * no hours that day. Today's row is marked after mount (clock-derived, same
 * rule as OrderWindowScheduleBlock).
 */
function HoursTable({ ordersMap, visitMap, ordersLabel, visitLabel, closedLabel, tableLabel }) {
  const tDays = useTranslations("producer.detail.order_window.days");
  const tWindow = useTranslations("producer.detail.order_window");
  // Same as the ordinary hours card above: the day is read on the client
  // after hydration (useMountMoment), so server HTML marks no day.
  const mountMoment = useMountMoment();
  const todayIndex = mountMoment ? israelNowParts(mountMoment).dayIndex : -1;
  const days = [0, 1, 2, 3, 4, 5, 6].filter(
    (d) => (ordersMap?.[d]?.length ?? 0) > 0 || (visitMap?.[d]?.length ?? 0) > 0,
  );
  // The same two layers as the hours cards (MEH-1917): consecutive days whose
  // BOTH columns match merge into one row («ראשון–חמישי»), and the full week,
  // a row per day, sits behind the same «כל השבוע» disclosure.
  const sameCell = (a, b) =>
    (a?.length ?? 0) === (b?.length ?? 0) &&
    (a ?? []).every((r, i) => r.open === b[i].open && r.close === b[i].close);
  const groups = [];
  for (const d of days) {
    const prev = groups[groups.length - 1];
    if (
      prev &&
      prev.to === d - 1 &&
      sameCell(ordersMap?.[prev.to], ordersMap?.[d]) &&
      sameCell(visitMap?.[prev.to], visitMap?.[d])
    ) {
      prev.to = d;
    } else {
      groups.push({ from: d, to: d });
    }
  }
  const hasMergedRows = groups.length < days.length;
  const [expanded, setExpanded] = useState(false);
  const rows = expanded || !hasMergedRows ? days.map((d) => ({ from: d, to: d })) : groups;
  const dayLabel = ({ from, to }) =>
    from === to
      ? tDays(DAY_LABEL_KEYS[from])
      : `${tDays(DAY_LABEL_KEYS[from])}–${tDays(DAY_LABEL_KEYS[to])}`;
  const cell = (ranges) =>
    ranges?.length ? (
      // dir="ltr" keeps the digits in order; items-end puts each range
      // under its column's heading on the RTL page. rtl-ok
      <span dir="ltr" className="inline-flex flex-col items-end">
        {ranges.map((r) => (
          <span key={`${r.open}-${r.close}`} className="whitespace-nowrap">
            {humanTime(r.open)}–{humanTime(r.close)}
          </span>
        ))}
      </span>
    ) : (
      closedLabel
    );
  return (
    <div className="border border-border rounded-md bg-surface overflow-hidden">
      <table className="w-full text-sm" data-testid="hours-table" aria-label={tableLabel}>
        <thead>
          <tr className="border-b border-border text-text">
            {/* The day column needs no heading: its cells are day names. */}
            <td className="px-3.5 py-2.5" />
            <th scope="col" className="px-2 py-2.5 text-start font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <CalendarCheck size={16} className="shrink-0 text-primary-dark" aria-hidden="true" />
                {ordersLabel}
              </span>
            </th>
            <th scope="col" className="px-3.5 py-2.5 text-start font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <Storefront size={16} className="shrink-0 text-primary-dark" aria-hidden="true" />
                {visitLabel}
              </span>
            </th>
          </tr>
        </thead>
        <tbody id="hours-table-rows">
          {rows.map((row) => {
            const d = row.from;
            const isToday = todayIndex >= row.from && todayIndex <= row.to;
            return (
              <tr
                key={`${row.from}-${row.to}`}
                data-testid="hours-table-row"
                data-day={d}
                data-day-to={row.to !== row.from ? row.to : undefined}
                data-today={isToday ? "true" : undefined}
                className={`align-top ${isToday ? "font-medium text-text" : "text-fg-muted"}`}
              >
                <th scope="row" className={`px-3.5 py-1.5 text-start ${isToday ? "font-medium" : "font-normal"}`}>
                  <span className="flex items-center gap-1.5">
                    {dayLabel(row)}
                    {/* The same «היום» chip the week list carries, so today
                        is said in words, not by weight alone. */}
                    {isToday && (
                      <span
                        data-testid="hours-table-today-chip"
                        className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-normal text-primary-dark"
                      >
                        {tWindow("today")}
                      </span>
                    )}
                  </span>
                </th>
                <td className="px-2 py-1.5">{cell(ordersMap?.[d])}</td>
                <td className="px-3.5 py-1.5">{cell(visitMap?.[d])}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hasMergedRows && (
        <Pressable
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls="hours-table-rows"
          data-testid="hours-table-week-toggle"
          className="flex min-h-touch w-full items-center justify-center gap-1 border-t border-border px-3.5 py-2.5 text-sm text-fg-muted transition hover:text-text focus-visible:ring-2 focus-visible:ring-primary"
        >
          {expanded ? tWindow("hide_week") : tWindow("show_week")}
          <CaretDown size={12} aria-hidden="true" className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
        </Pressable>
      )}
    </div>
  );
}

/** parsed-hours map (dayIndex → ranges) → the order_window shape. */
function hoursMapAsOrderWindow(map) {
  return Object.fromEntries(
    Object.entries(map).map(([day, ranges]) => [ORDER_DAY_KEYS[Number(day)], ranges]),
  );
}

/** order_window → the parsed-hours map shape (dayIndex → ranges), or null. */
function orderWindowAsHoursMap(orderWindow) {
  const days = openDaysOf(orderWindow);
  return days.length ? Object.fromEntries(days.map((d) => [d.dayIndex, d.ranges])) : null;
}

/**
 * MEH-4563 «שעות נוספות»: one card per service inside «שעות», its name with
 * «פתוח עכשיו» while it is open, then «פתוח 24 שעות, כל השבוע» or its week.
 * The header status stays the business's own: a fridge open at night does not
 * make the nursery open. Every service of `producer.extra_hours`, or nothing.
 * @param {{ producer: any }} props
 */
export function ExtraHoursSets({ producer }) {
  const t = useTranslations("producer.extra_hours");
  const tOpen = useTranslations("opening_hours");
  // The render moment, not the mount: the status is in the server HTML and
  // only its text can change on hydration (lib/use-israel-today.js).
  const now = useNow();
  const items = extraHoursOf(producer);
  if (items.length === 0) return null;
  const isOpen = extraOpenAt(producer, now);

  return items.map((item) => {
    const label = (
      <>
        {t(`kinds.${item.kind}`)}
        {isOpen(item) && (
          <span className="text-xs font-semibold text-primary" data-testid="extra-hours-open-now">
            {tOpen("open_now")}
          </span>
        )}
      </>
    );
    // A scheduled service is the same card as the order and visit sets
    // (OrderWindowScheduleBlock); a 24/7 one has no week to list.
    if (!item.always_open) {
      return (
        <div key={item.kind} data-kind={item.kind}>
          <OrderWindowScheduleBlock orderWindow={item.hours} label={label} setKey="extra" tidPrefix={`extra-${item.kind}`} />
        </div>
      );
    }
    return (
      <div key={item.kind} data-testid="hours-set" data-set="extra" data-kind={item.kind}>
        <div className="border border-border rounded-md bg-surface overflow-hidden">
          <SetHeader label={label} setKey="extra" />
          <p className="px-3.5 py-3.5 text-sm text-fg-muted" data-testid="extra-hours-always-open-line">
            {t("always_open")}
          </p>
        </div>
      </div>
    );
  });
}

/**
 * MEH-2803 — the business page's ONE hours section, «שעות».
 *
 * Two facts can live here, each under its own label: when the business takes
 * orders (`order_window`, + upcoming special dates) and when the place is open
 * to visitors (store hours, `resolveStoreHours`). When both parse AND match day
 * by day they are one fact, said once, under «הזמנות וביקור במקום» with the
 * order-window card. Either side unreadable → both sets, labelled — an
 * unreadable string is never merged (sameWeeklyHours returns false on null).
 * Upcoming special dates also block the merge: they are ORDER overrides, and
 * under «הזמנות וביקור במקום» they would claim the shop keeps them too.
 *
 * Gate: order rows or upcoming specials, OR store hours. Neither → null, no
 * heading. Upcoming specials are clock-derived and arrive after mount (same
 * rule as OrderWindowScheduleBlock), so an override-only business's section
 * appears then.
 *
 * Does NOT: show a status (ProducerHeader owns it, MEH-1305 A), touch pickup
 * points' own hours (DeliveryBlock / MiniMap, MEH-1509), or add a section-nav
 * pill (no new nav entry, section-nav.js).
 * Guard: __tests__/ProducerHoursSection.test.jsx («one fact, one place»).
 */
export function ProducerHoursSection({ producer }) {
  const t = useTranslations("producer.detail.hours");
  const tClosed = useTranslations("opening_hours");
  const orderWindow = producer?.order_window;
  const specialHours = producer?.special_hours ?? null;
  const upcoming = useUpcomingSpecialDates(specialHours);

  const storeHours = resolveStoreHours(producer);
  // A map whose every range is malformed (the English grammar does not check
  // close > open, e.g. an overnight «22:00-02:00») would render NO rows in the
  // shared card, which then returns null and drops the visit set. Treat it as
  // unreadable, so the MEH-2604 «as typed» fallback shows it.
  const parsedStore = storeHours ? parseHours(storeHours) : null;
  const storeMap =
    parsedStore && getOrderWindowRanges(hoursMapAsOrderWindow(parsedStore)).length > 0
      ? parsedStore
      : null;
  const hasOrders = getOrderWindowRanges(orderWindow).length > 0 || upcoming.length > 0;
  // MEH-4563: a business whose only hours are a 24/7 fridge still gets «שעות».
  const hasExtra = extraHoursOf(producer).length > 0;
  if (!hasOrders && !storeHours && !hasExtra) return null;
  // MEH-2447: «פתוח למבקרים» would contradict her «בתיאום מראש» answer.
  const visitLabel =
    producer.by_arrangement && producer.has_physical_location !== false
      ? t("label_visit_arranged")
      : t("label_visit");
  const merged =
    hasOrders &&
    upcoming.length === 0 &&
    sameWeeklyHours(orderWindowAsHoursMap(orderWindow), storeMap);
  // Design pass 09/12 (Sapir chose it): two readable weekly sets that differ
  // were two near-identical cards, one under the other. They become ONE table,
  // a row per day, a column per set, so the reader compares a day across the
  // row. A business with special dates (order overrides) keeps the two
  // cards: the overrides belong under the orders set only. The test reads the
  // stored overrides, not the upcoming ones: those are clock-derived and arrive
  // after mount, and the section must not swap layout after the first frame.
  const table = hasOrders && !merged && storeMap && !hasAnyOverride(specialHours);

  if (table) {
    return (
      <section id="section-business-hours" className="mt-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="producer-hours">
        <SectionHeading size="content" className="mb-3">{t("heading")}</SectionHeading>
        <HoursTable
          ordersMap={orderWindowAsHoursMap(orderWindow)}
          visitMap={storeMap}
          ordersLabel={t("label_orders")}
          visitLabel={visitLabel}
          tableLabel={t("heading")}
          closedLabel={tClosed("closed_day")}
        />
      </section>
    );
  }

  return (
    <section id="section-business-hours" className="mt-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="producer-hours">
      <SectionHeading size="content" className="mb-3">{t("heading")}</SectionHeading>
      <div className="space-y-3">
        {hasOrders && (
          <OrderWindowScheduleBlock
            orderWindow={orderWindow}
            specialHours={specialHours}
            label={merged ? t("label_both") : t("label_orders")}
          />
        )}
        {/* MEH-2803 option ב׳ (Sapir, 07/11): the visit set is the SAME card
            as the orders set — header row inside, the week shown at once —
            instead of OpeningHours' collapsed «היום · …» row, which on a closed
            day told a visitor only «היום · סגור». Unparseable text keeps the
            MEH-2604 rule: shown as typed, inside the same card. */}
        {storeHours && !merged && storeMap && (
          <OrderWindowScheduleBlock
            orderWindow={hoursMapAsOrderWindow(storeMap)}
            label={visitLabel}
            setKey="visit"
          />
        )}
        {storeHours && !merged && !storeMap && (
          <div data-testid="hours-set" data-set="visit">
            <div className="border border-border rounded-md bg-surface overflow-hidden">
              <SetHeader label={visitLabel} setKey="visit" />
              <p data-testid="hours-raw" className="px-3.5 py-2.5 text-sm text-text">
                <HoursText text={storeHours.trim()} />
              </p>
            </div>
          </div>
        )}
        {/* MEH-4563: «שעות נוספות», after the business's own hours. */}
        <ExtraHoursSets producer={producer} />
      </div>
    </section>
  );
}
