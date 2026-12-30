// @ts-check
"use client";

/**
 * Module:   OrderLate
 * Purpose:  «מתעכבים?» beside the hour of a confirmed order: pick how late,
 *           read the new hour, save it. The site tells the customer; for an
 *           order the business added itself, a ready WhatsApp text to send.
 * Touches:  lib/order-late.js (the save).
 * Does NOT: send anything itself: the server does, and the business sends its
 *           own WhatsApp from its own phone.
 * Related:  OrderCard.jsx (draws it), OrderEditDialog.jsx and
 *           OrderEditResult.jsx (the same shape for the products)
 * History:  MEH-4035 (creation; Sapir 27/12/2026: beside the hour); MEH-4467
 *           (the site tells a customer who ordered on it, 29/12/2026)
 */

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import ShareMessageActions from "@/components/ShareMessageActions";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import PillChoice from "@/components/ui/PillChoice";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import { detailToMessage } from "@/lib/errors";
import { canMarkLate, firstHour, hoursText, isLater, lateChoices, lateWindow, markLate } from "@/lib/order-late";
import { replyName } from "@/lib/order-reminder";
import { handoverOf, hhmm } from "@/lib/product-orders";

const OTHER = "other";

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
function LateDialog({ order: live, onClose, onDone }) {
  // The board refreshes behind the open form; the choices belong to this hour.
  const [order] = useState(live);
  const [choices] = useState(() => lateChoices(live));
  const t = useTranslations("dashboard.producer.orders.late");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const tCommon = useTranslations("common");
  const titleId = useId();
  const [picked, setPicked] = useState(choices.length ? "" : OTHER);
  const [typed, setTyped] = useState(choices.at(-1)?.starts ?? hhmm(handoverOf(order).start));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const starts = picked === OTHER ? typed : choices.find((c) => String(c.minutes) === picked)?.starts;

  const save = async (/** @type {any} */ e) => {
    e.preventDefault();
    if (busy || !starts) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await markLate(order.id, starts));
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed"));
      setBusy(false);
    }
  };
  const next = starts && isLater(order, starts) ? lateWindow(order, starts) : null;

  return (
    <Dialog mobileSheet labelledBy={titleId} size="sm" as="form" onSubmit={save} onClose={onClose} testId="order-late-dialog">
      <div className="space-y-4">
        <Heading level={2} size={3} id={titleId}>{t("title")}</Heading>
        <PillChoice
          hideLabel
          label={t("title")}
          options={[...choices.map((c) => ({ value: String(c.minutes), label: t(`in_${c.minutes}`) })), { value: OTHER, label: t("other") }]}
          value={picked}
          onChange={(/** @type {string} */ value) => { setPicked(value); setError(null); }}
          testId="order-late-choices"
        />
        {picked === OTHER && <TimeOfDaySelect label={t("other")} value={typed} onChange={(value) => { setTyped(value); setError(null); }} testId="order-late-time" />}
        <p className="font-bold text-text empty:hidden" aria-live="polite" data-testid="order-late-preview">
          {next && t("new_hour", { now: hoursText(next), was: hoursText(firstHour(order)) })}
        </p>
        {error && <InlineMessage tone="error">{error}</InlineMessage>}
        <ActionRow>
          <Button type="submit" loading={busy} disabled={!starts} data-testid="order-late-save">{t("save")}</Button>
          <Button variant="outlined" type="button" onClick={onClose} data-autofocus>{tCommon("back")}</Button>
        </ActionRow>
      </div>
    </Dialog>
  );
}

/** The new hour, and who tells the customer. @param {{ before: any, order: any, onClose: () => void }} props */
function LateResult({ before, order, onClose }) {
  const t = useTranslations("dashboard.producer.orders.late");
  const tDash = useTranslations("dashboard.producer");
  const tOrders = useTranslations("dashboard.producer.orders");
  const own = order.source === "owner";
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => box.current?.focus(), []);
  // As the order page and the email say it: the first hour, not the last one.
  const now = hoursText(handoverOf(order));
  const was = hoursText(firstHour(before));
  return (
    <div ref={box} tabIndex={-1} className="w-full space-y-2 rounded-md border border-border p-3 text-sm focus-ring" data-testid="order-late-result">
      <p className="font-semibold">{t("new_hour", { now, was })}</p>
      {!own && order.customer_phone && <p>{tOrders("site_tells")}</p>}
      {own && order.customer_phone && (
        <ShareMessageActions text={t("message", { name: replyName(order.customer_name), now, was })} phone={order.customer_phone} testIdPrefix="order-late-tell" />
      )}
      <Button type="button" variant="text" size="sm" className="-mx-2 -mb-2 !px-2" onClick={onClose} data-testid="order-late-result-close">{tDash("whats_new.card_close")}</Button>
    </div>
  );
}

/** @param {{ order: any, onChanged: (order: any) => void }} props */
export default function OrderLate({ order, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.late");
  const [open, setOpen] = useState(false);
  const [before, setBefore] = useState(/** @type {any} */ (null));
  const done = (/** @type {any} */ updated) => {
    setOpen(false);
    setBefore(order);
    onChanged(updated);
  };
  return (
    <>
      {canMarkLate(order) && (
        <Button variant="text" size="sm" className="-my-2 -me-2 ms-3.5 !px-2" onClick={() => setOpen(true)} data-testid="order-late-open">{t("button")}</Button>
      )}
      {before && <LateResult before={before} order={order} onClose={() => setBefore(null)} />}
      {open && <LateDialog order={order} onClose={() => setOpen(false)} onDone={done} />}
    </>
  );
}
