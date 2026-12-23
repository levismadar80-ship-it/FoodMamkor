// @ts-check
"use client";
/**
 * Module:   RescueScheduleStrip
 * Purpose:  One line per pickup point under the counters on the rescue tab:
 *           what tomorrow's routine bag is, and «לדלג על מחר» (or «לבטל את
 *           הדילוג»). Shown only for a point whose routine covers tomorrow.
 * Does NOT: edit the routine (RescueScheduleForm, its own page), publish a
 *           bag (the hourly job does) or decide whether a skip cancels one:
 *           the skip route cancels a bag already up in the same transaction,
 *           and answers 409 first when someone reserved it (then we ask).
 * Related:  backend/app/routers/rescue.py (schedule routes) ·
 *           components/dashboard/RescueTab.jsx (the host)
 * History:  MEH-3703 (creation; placement C, Sapir 24/11). Several branches
 *           (04/12): «לדלג על מחר בכל הנקודות» when two or more points would
 *           publish tomorrow; a point with reservations still asks on its row.
 */

import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { Link as LocaleLink } from "@/i18n/navigation";

import api from "@/lib/api";
import { ListMySchedulesProducersMeRescueSchedulesGetResponse as SchedulesOut } from "@/lib/generated/api.zod";
import { DAY_MS, routinePlan, shekels } from "@/lib/rescue";
import { israelToday } from "@/lib/israel-date";
import useIsraelToday from "@/lib/use-israel-today";
import { detailToMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";

/** Tomorrow on the Israel clock, and its mask bit (Sunday = 1). @param {string} today */
export function tomorrowOf(today) {
  const next = new Date(Date.parse(`${today}T12:00:00Z`) + DAY_MS);
  // Noon UTC is the same calendar day in Israel, so israelToday reads it right.
  return { day: israelToday(next), bit: 1 << next.getUTCDay() };
}

/**
 * The points whose routine will put up tomorrow's bag: running, able to
 * publish (the server's `publishing`), tomorrow is one of its days and its bag
 * was not cancelled. A skipped tomorrow still shows, so the skip can be taken
 * back.
 * @param {any[]} rows @param {string} today
 */
export function tomorrowRows(rows, today) {
  const { day, bit } = tomorrowOf(today);
  return rows
    .filter(
      (r) =>
        r.publishing &&
        r.schedule &&
        !r.schedule.paused &&
        (r.schedule.weekdays & bit) !== 0 &&
        !(r.closed_days || []).includes(day),
    )
    .map((r) => ({ ...r, skipped: (r.schedule.skip_dates || []).includes(day) }));
}

const HTTP_CONFLICT = 409;

/** @param {{ today?: string, onChanged: () => void }} props */
export default function RescueScheduleStrip({ today, onChanged }) {
  const t = useTranslations("rescue.schedule");
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [loadFailed, setLoadFailed] = useState(false);
  // The points whose skip waits for a «yes»: someone reserved their bag.
  const [asking, setAsking] = useState(/** @type {string[]} */ ([]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fallbackDay = useIsraelToday(); // MEH-3861: when no `today` is passed

  const load = useCallback(() => {
    api
      .get("/producers/me/rescue/schedules")
      .then((r) => {
        // Rule 19: the shape is checked before it is read; a bad one is a failure.
        const parsed = SchedulesOut.safeParse(r.data);
        if (!parsed.success) throw new Error("bad schedules payload");
        setRows(parsed.data);
      })
      // Hiding the strip would say «no bag tomorrow» about a bag that goes up.
      .catch(() => setLoadFailed(true));
  }, []);
  useEffect(load, [load]);

  if (loadFailed) {
    return (
      <ListLoadError
        message={t("failed")}
        onRetry={() => {
          setLoadFailed(false);
          load();
        }}
        testId="rescue-schedule-error"
        className="py-2"
      />
    );
  }
  if (!rows) return null;
  const shown = tomorrowRows(rows, today || fallbackDay);
  if (shown.length === 0) return null;
  const { day } = tomorrowOf(today || fallbackDay);
  const many = shown.length > 1;
  const notSkipped = shown.filter((r) => !r.skipped);

  /** @param {any} row @param {boolean} [confirmed] the business said yes to cancelling reservations */
  async function skip(row, confirmed = false) {
    setBusy(true);
    setError("");
    const loc = row.producer_location_id;
    try {
      if (row.skipped) {
        await api.delete(`/producers/me/rescue/locations/${loc}/schedule/skips/${day}`);
      } else {
        // The server cancels a bag already up, in the same transaction.
        await api.put(`/producers/me/rescue/locations/${loc}/schedule/skips/${day}`, null, confirmed ? { params: { cancel_reserved: true } } : undefined);
      }
      setAsking((ids) => ids.filter((id) => id !== loc));
      load();
      onChanged();
    } catch (err) {
      if (!confirmed && !row.skipped && err?.response?.status === HTTP_CONFLICT) {
        setAsking((ids) => [...ids, loc]); // someone reserved tomorrow's bag: ask first
      } else {
        setError(detailToMessage(err?.response?.data?.detail) || t("failed"));
      }
    } finally {
      setBusy(false);
    }
  }

  // Every point at once. A point with reservations is not cancelled here: it
  // answers 409 and its own row asks, as a single skip does.
  async function skipAll() {
    setBusy(true);
    setError("");
    const results = await Promise.allSettled(
      notSkipped.map((r) => api.put(`/producers/me/rescue/locations/${r.producer_location_id}/schedule/skips/${day}`)),
    );
    const ask = [];
    let other = "";
    results.forEach((res, i) => {
      if (res.status === "fulfilled") return;
      if (res.reason?.response?.status === HTTP_CONFLICT) ask.push(notSkipped[i].producer_location_id);
      else other = detailToMessage(res.reason?.response?.data?.detail) || t("failed");
    });
    setAsking(ask);
    setError(other);
    setBusy(false);
    load();
    onChanged();
  }

  return (
    <section className="space-y-2" data-testid="rescue-schedule-strip">
      {notSkipped.length > 1 && (
        <Button type="button" variant="outlined" size="sm" disabled={busy} onClick={skipAll} data-testid="rescue-schedule-skip-all">
          {t("skip_all_tomorrow")}
        </Button>
      )}
      {shown.map((row) => {
        const s = row.schedule;
        // Tomorrow's own hours and bags when its weekday has a row of its own.
        const plan = routinePlan(s, tomorrowOf(today || fallbackDay).bit);
        const place = row.label || row.address || "";
        // The window is isolated left-to-right (LRI before {from}, PDI after
        // {to}, the dash between them inside), or the Hebrew line shows it
        // backwards, «20:00–18:00».
        const values = { place, qty: plan.qty, price: `${shekels(s.price_agorot)}\u00A0${MARKET.currencySymbol}`, from: `\u2066${plan.pickup_start}`, to: `${plan.pickup_end}\u2069` };
        // Whole keys, never built from parts, so the unused-key scan can read them.
        const key = row.skipped
          ? many && place ? "strip_skipped_at" : "strip_skipped"
          : many && place ? "strip_on_at" : "strip_on";
        return (
          <div key={row.producer_location_id} className="border border-border rounded-md px-4 py-3 bg-surface-card space-y-2" data-testid="rescue-schedule-row">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-body-sm text-sm text-text" data-testid="rescue-schedule-line">
                {t(key, values)}
              </p>
              {!asking.includes(row.producer_location_id) && (
                <Button
                  type="button"
                  variant="outlined"
                  size="sm"
                  disabled={busy}
                  onClick={() => skip(row)}
                  data-testid={row.skipped ? "rescue-schedule-unskip" : "rescue-schedule-skip"}
                >
                  {t(row.skipped ? "unskip_tomorrow" : "skip_tomorrow")}
                </Button>
              )}
            </div>
            {asking.includes(row.producer_location_id) && (
              <div className="space-y-2" data-testid="rescue-schedule-ask">
                <p className="font-body-sm text-sm text-text">{t("skip_has_orders")}</p>
                <ActionRow>
                  <Button type="button" variant="danger" size="sm" disabled={busy} onClick={() => skip(row, true)} data-testid="rescue-schedule-skip-yes">
                    {t("skip_yes")}
                  </Button>
                  <Button type="button" variant="outlined" size="sm" disabled={busy} onClick={() => setAsking((ids) => ids.filter((id) => id !== row.producer_location_id))} data-testid="rescue-schedule-skip-no">
                    {t("skip_no")}
                  </Button>
                </ActionRow>
              </div>
            )}
          </div>
        );
      })}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <LocaleLink href="/producer/dashboard/rescue/schedule" className="font-body-sm text-sm text-primary underline" data-testid="rescue-schedule-edit-link">
        {t("edit_link")}
      </LocaleLink>
    </section>
  );
}
