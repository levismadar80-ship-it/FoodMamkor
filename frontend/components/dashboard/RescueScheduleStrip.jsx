// @ts-check
"use client";
/**
 * Module:   RescueScheduleStrip
 * Purpose:  «מחר» on the surprise bags screen: one summary of every pickup
 *           point, «לדלג על מחר» for all of them, and behind «לפי נקודה» each
 *           point's own line, skip, codes and cancel. A business with one
 *           point sees its line at once.
 * Does NOT: edit the routine (RescueScheduleForm, its own page), publish a
 *           bag (the hourly job does), count anything (lib/rescue-day.js) or
 *           decide whether a skip cancels one: the skip route cancels a bag
 *           already up in the same transaction, and answers 409 first when
 *           someone reserved it (then we ask).
 * Related:  backend/app/routers/rescue.py (schedule routes) ·
 *           components/dashboard/RescueTab.jsx (the host, which reads the rows)
 * History:  MEH-3703 (creation; placement C, Sapir 24/11). Several branches
 *           (04/12): «לדלג על מחר בכל הנקודות». MEH-4480 (23/12): one summary
 *           card instead of a box per point, holding tomorrow's reservations
 *           and cancel links too, which were two more lists on the screen.
 */

import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { shekels } from "@/lib/rescue";
import { tomorrowOf } from "@/lib/rescue-day";
import { detailToMessage } from "@/lib/errors";
import RescueDisclosure from "@/components/dashboard/RescueDisclosure";
import RescueNotice from "@/components/dashboard/RescueNotice";
import RescueOfferCancel from "@/components/dashboard/RescueOfferCancel";
import RescueOrderRow from "@/components/dashboard/RescueOrderRow";
import { bagLine, RESCUE_CARD } from "@/components/dashboard/RescueTodayCard";
import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";

const HTTP_CONFLICT = 409;

/**
 * @param {{
 *   tomorrow: ReturnType<typeof import("@/lib/rescue-day").rescueDay>["tomorrow"],
 *   today: string,
 *   pointName: (locationId: string) => string,
 *   onChanged: () => Promise<unknown> | void,
 *   actions: import("./RescueOrderRow").OrderActions,
 *   cancel: import("./RescueOfferCancel").CancelState,
 *   notice: import("./RescueNotice").Notice,
 * }} props
 */
export default function RescueScheduleStrip({ tomorrow, today, pointName, onChanged, actions, cancel, notice }) {
  const t = useTranslations("rescue.schedule");
  const tDash = useTranslations("rescue.dashboard");
  // The points whose skip waits for a «yes»: someone reserved their bag.
  const [asking, setAsking] = useState(/** @type {string[]} */ ([]));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const { points } = tomorrow;
  if (points.length === 0) return null;
  const { day } = tomorrowOf(today);
  const many = points.length > 1;
  const skippable = points.filter((p) => p.routine && !p.skipped && !p.byHand);

  /** @param {any} point @param {boolean} [confirmed] the business said yes to cancelling reservations */
  async function skip(point, confirmed = false) {
    setBusy(true);
    setError("");
    try {
      if (point.skipped) {
        await api.delete(`/producers/me/rescue/locations/${point.id}/schedule/skips/${day}`);
      } else {
        // The server cancels a bag already up, in the same transaction.
        await api.put(`/producers/me/rescue/locations/${point.id}/schedule/skips/${day}`, null, confirmed ? { params: { cancel_reserved: true } } : undefined);
      }
      setAsking((ids) => ids.filter((id) => id !== point.id));
      await onChanged();
    } catch (err) {
      const response = /** @type {any} */ (err)?.response;
      if (!confirmed && !point.skipped && response?.status === HTTP_CONFLICT) {
        setAsking((ids) => [...ids, point.id]); // someone reserved tomorrow's bag: ask first
      } else {
        setError(detailToMessage(response?.data?.detail) || t("failed"));
      }
    } finally {
      setBusy(false);
    }
  }

  // Every point at once. A point with reservations is not cancelled here: it
  // answers 409 and its own row asks, as a single skip does. The rows are
  // opened then, or the button would seem to have done nothing.
  async function skipAll() {
    setBusy(true);
    setError("");
    const results = await Promise.allSettled(
      skippable.map((p) => api.put(`/producers/me/rescue/locations/${p.id}/schedule/skips/${day}`)),
    );
    const ask = /** @type {string[]} */ ([]);
    let other = "";
    results.forEach((res, i) => {
      if (res.status === "fulfilled") return;
      if (res.reason?.response?.status === HTTP_CONFLICT) ask.push(skippable[i].id);
      else other = detailToMessage(res.reason?.response?.data?.detail) || t("failed");
    });
    setAsking(ask);
    if (ask.length > 0) setOpen(true);
    setError(other);
    await onChanged();
    setBusy(false);
  }

  const summary = [
    many && tDash("points_count", { count: tomorrow.open }),
    tomorrow.bags > 0 && tDash("qty", { qty: tomorrow.bags }),
    tomorrow.items > 0 && tDash("items_count", { count: tomorrow.items }),
    tomorrow.ordersRead && tDash("reserved_count", { count: tomorrow.reserved }),
  ].filter(Boolean).join(" · ");

  const rows = (
    <ul className="divide-y divide-border">
      {points.map((point) => (
        <li key={point.id} className="py-3 first:pt-1 last:pb-0 space-y-2" data-testid="rescue-schedule-row">
          {many && pointName(point.id) && <Heading level={3} size={4} data-testid="rescue-schedule-place">{pointName(point.id)}</Heading>}
          <PointLine point={point} />
          {point.cards.map((/** @type {any} */ card) => (
            <TomorrowBag key={card.id} card={card} point={point} actions={actions} cancel={cancel} notice={notice} />
          ))}
          {point.routine && (point.skipped || !point.byHand) && (asking.includes(point.id) ? (
            <div className="space-y-2" data-testid="rescue-schedule-ask">
              <p className="text-sm text-text">{t("skip_has_orders")}</p>
              <ActionRow>
                <Button variant="danger" size="sm" disabled={busy} onClick={() => skip(point, true)} data-testid="rescue-schedule-skip-yes">
                  {t("skip_yes")}
                </Button>
                <Button variant="outlined" size="sm" disabled={busy} onClick={() => setAsking((ids) => ids.filter((id) => id !== point.id))} data-testid="rescue-schedule-skip-no">
                  {t("skip_no")}
                </Button>
              </ActionRow>
            </div>
          ) : (
            <Button variant="outlined" size="sm" disabled={busy} onClick={() => skip(point)} data-testid={point.skipped ? "rescue-schedule-unskip" : "rescue-schedule-skip"}>
              {t(point.skipped ? "unskip_tomorrow" : "skip_tomorrow")}
            </Button>
          ))}
        </li>
      ))}
    </ul>
  );

  return (
    <section data-testid="rescue-schedule-strip">
      <Heading level={2} size={3} className="mb-2">{tDash("tomorrow_title")}</Heading>
      <div className={`${RESCUE_CARD} space-y-3`}>
        {many ? (
          <>
            <p className="text-sm font-medium text-text" data-testid="rescue-tomorrow-summary">
              {tomorrow.open > 0 ? summary : t(points.every((p) => p.skipped) ? "strip_skipped" : "strip_none")}
            </p>
            {skippable.length > 1 && (
              <Button variant="outlined" size="sm" disabled={busy} onClick={skipAll} data-testid="rescue-schedule-skip-all">
                {t("skip_all_tomorrow")}
              </Button>
            )}
            <div className="border-t border-border">
              <RescueDisclosure title={tDash("by_point")} open={open} onToggle={() => setOpen((v) => !v)} testId="rescue-tomorrow-by-point">
                {rows}
              </RescueDisclosure>
            </div>
          </>
        ) : rows}
        {error && <InlineMessage tone="error">{error}</InlineMessage>}
      </div>
    </section>
  );
}

/** What the routine will put up tomorrow, or that it is skipped. A bag already up says it itself. @param {{ point: any }} props */
function PointLine({ point }) {
  const t = useTranslations("rescue.schedule");
  if (point.planned) {
    // The window is isolated left-to-right (LRI before {from}, PDI after {to},
    // the dash between them inside), or the Hebrew line shows it backwards.
    const { plan } = point;
    const values = { qty: plan.qty, price: `${shekels(point.routine.schedule.price_agorot)}\u00A0${MARKET.currencySymbol}`, from: `\u2066${plan.pickup_start}`, to: `${plan.pickup_end}\u2069` };
    return <p className="text-sm text-text" data-testid="rescue-schedule-line">{t("strip_on", values)}</p>;
  }
  if (point.skipped && point.bags === 0) {
    return <p className="text-sm text-text" data-testid="rescue-schedule-line">{t("strip_skipped")}</p>;
  }
  return null;
}

/**
 * One bag already up for tomorrow, with its codes.
 * @param {{ card: any, point: any, actions: import("./RescueOrderRow").OrderActions, cancel: import("./RescueOfferCancel").CancelState, notice: import("./RescueNotice").Notice }} props
 */
function TomorrowBag({ card, point, actions, cancel, notice }) {
  const t = useTranslations("rescue.dashboard");
  const { offer, orders } = card;
  const reserved = orders.filter((/** @type {any} */ o) => o.status === "reserved");
  // «לדלג על מחר» cancels the routine's one bag; a second link beside it would
  // be the same action twice. A bag published by hand keeps its own link.
  const bySkip = point.routine && !point.skipped && !point.byHand && !offer?.item_name && point.cards.filter((/** @type {any} */ c) => c.cancellable && !c.offer?.item_name).length === 1;
  return (
    <div className="space-y-1" data-testid="rescue-tomorrow-bag">
      <p className="text-sm text-text" data-testid="rescue-tomorrow-line">
        {bagLine(t, card, offer?.item_name)}
      </p>
      {orders.length > 0 && (
        <ul>
          {orders.map((/** @type {any} */ o) => <RescueOrderRow key={o.id} order={o} closed={false} tomorrow actions={actions} />)}
        </ul>
      )}
      <RescueNotice notice={notice} at="orders" id={card.id} />
      {card.cancellable && !bySkip && <RescueOfferCancel offer={offer} open={reserved.length} tomorrow cancel={cancel} />}
      <RescueNotice notice={notice} at="cancel" id={card.id} />
    </div>
  );
}
