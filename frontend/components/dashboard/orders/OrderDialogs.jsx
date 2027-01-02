// @ts-check
"use client";

/**
 * Module:   OrderDialogs
 * Purpose:  The four forms an order action may need: a final price after
 *           weighing, a decline reason, a proposed change, a hand-over code,
 *           and a cancel note. Each one posts its action and hands the
 *           server's updated order back.
 * Touches:  POST /producers/me/product-orders/{id}/{action} via lib/product-orders.
 * Does NOT: choose which dialog opens (OrderActions does) or validate a move
 *           (the server does; its Hebrew 409/422 is shown in the dialog).
 * History:  MEH-3316 (creation; stage 4 of MEH-3216); MEH-4012 (the confirm
 *           dialog asks the hour of a day order)
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Heading from "@/components/ui/Heading";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import { useOptionalAuth } from "@/lib/auth-context";
import { detailToMessage } from "@/lib/errors";
import { agorotFromInput, dayLabel, estimateKind, handoverOf, hhmm, shekelsPlain, shekelsText, soldOutChoices } from "@/lib/product-orders";
import { PARCEL_LEFT } from "@/lib/parcel";  // MEH-4467
import { useInPractice, useOrderAct } from "@/lib/practice-order";  // MEH-4882
import { useKeptDraft } from "@/lib/use-kept-draft";
import SHARED from "@/lib/server-constants.json";
import { toggleInSet } from "@/lib/toggle-in-set";
import { MARKET } from "@/lib/site-region";
import OptionalMark from "@/components/ui/OptionalMark";

const REASONS = /** @type {const} */ (["reason_stock", "reason_full", "reason_busy", "reason_closing", "reason_other"]);

/**
 * Posts one action and reports back. Returns [busy, error, run].
 * @param {{ order: any, onDone: (order: any) => void, forget?: () => void }} props
 *   forget: drops the text the dialog kept, once it was sent.
 */
function useAction({ order, onDone, forget }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const act = useOrderAct();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));
  /** @param {{ action: any, body?: Record<string, any> }} request */
  const run = async ({ action, body }) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await act(order.id, action, body);
      forget?.();
      onDone(updated);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("failed"));
    } finally {
      setBusy(false);
    }
  };
  return /** @type {const} */ ([busy, error, run]);
}

/** @param {{ id: string, title: string, busy: boolean, error: string|null, onClose: () => void, onSubmit: (e: any) => void, children: any, submitLabel?: string, danger?: boolean }} props  danger: the button ends the order, so it is red */
// MEH-4467: each dialog names its own send button (what pressing it does); «שליחה» is only the fallback.
export function FormDialog({ id, title, busy, error, onClose, onSubmit, children, submitLabel, danger = false }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const tCommon = useTranslations("common");
  const submit = (/** @type {any} */ e) => {
    e.preventDefault();
    onSubmit(e);
  };
  return (
    <Dialog mobileSheet labelledBy={id} size="sm" as="form" onSubmit={submit} onClose={onClose} testId={id}>
      <div className="space-y-4">
        <Heading level={2} size={3} id={id}>{title}</Heading>
        {children}
        {error && <InlineMessage tone="error">{error}</InlineMessage>}
        <ActionRow>
          <Button type="submit" variant={danger ? "danger" : "primary"} loading={busy}>{submitLabel ?? t("send")}</Button>
          <Button variant="outlined" type="button" onClick={onClose} data-autofocus>{tCommon("back")}</Button>
        </ActionRow>
      </div>
    </Dialog>
  );
}

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
export function ConfirmWeighedDialog({ order, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const tSheet = useTranslations("producer.detail.order_sheet"); // the same words as the order the business adds
  const [busy, error, run] = useAction({ order, onDone });
  const [price, setPrice] = useState(shekelsPlain(order.estimated_total_agorot));
  const [handover, setHandover] = useState("");
  // MEH-4012: a day order («השעה בתיאום») is confirmed with the hour agreed.
  const needsHour = handoverOf(order).open;
  // MEH-3974: «אחרי שקילה» only when a line is weighed; a range is just priced.
  const priceTitle = t(estimateKind(order.items) === "range" ? "final_price_range" : "final_price");
  const title = order.has_estimate ? priceTitle : tSheet("handover_time");
  const submit = () => {
    const agorot = agorotFromInput(price);
    const body = order.has_estimate && !Number.isNaN(agorot) ? { final_total_agorot: agorot } : {};
    run({ action: "confirm", body: needsHour && handover ? { ...body, handover_from: handover } : body });
  };
  return (
    <FormDialog id="order-confirm-dialog" title={title} submitLabel={t("confirm")} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      {needsHour && (
        <TimeOfDaySelect label={tSheet("handover_time")} value={handover} onChange={setHandover} optional required testId="order-handover-time" />
      )}
      {order.has_estimate && (
        <Input
          label={<>{priceTitle} <OptionalMark /></>}
          startAdornment={MARKET.currencySymbol}
          inputMode="decimal"
          value={price}
          onChange={(/** @type {any} */ e) => setPrice(e.target.value)}
          helperText={t("final_price_help", { max: shekelsText(order.estimated_total_agorot) })}
        />
      )}
    </FormDialog>
  );
}

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
export function DeclineDialog({ order, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const [{ reason, other }, setText, forget] = useKeptDraft(`order-decline:${order.id}`, { reason: /** @type {string} */ (REASONS[0]), other: "" });
  const [busy, error, run] = useAction({ order, onDone, forget });
  // MEH-4572 chunk E: «אזל המלאי» can also mark what ran out on the site, so
  // the next customer does not order it. Nothing is ticked until she ticks it.
  const choices = soldOutChoices(order);
  const canMark = reason === "reason_stock" && order.can_mark_sold_out && choices.dishes.length + choices.addOns.length > 0;
  const [gone, setGone] = useState(/** @type {Set<string>} */ (new Set()));
  const toggle = (/** @type {string} */ key) => setGone(toggleInSet(gone, key));
  const submit = () => {
    const note = reason === "reason_other" ? other.trim() : t(reason);
    /** @type {Record<string, any>} */
    const body = note ? { note } : {};
    if (canMark) {
      const dishes = choices.dishes.filter((d) => gone.has(`p:${d.id}`)).map((d) => d.id);
      const addOns = choices.addOns.filter((o) => gone.has(`o:${o.id}`)).map((o) => o.id);
      if (dishes.length) body.sold_out_product_ids = dishes;
      if (addOns.length) body.sold_out_option_ids = addOns;
    }
    run({ action: "decline", body });
  };
  return (
    <FormDialog id="order-decline-dialog" title={t("decline_title")} submitLabel={t("decline")} danger busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      {/* The title above is the question; a label would say it twice. */}
      <Select
        aria-labelledby="order-decline-dialog"
        value={reason}
        onChange={(/** @type {any} */ e) => {
          setText({ reason: e.target.value, other });
          setGone(new Set());
        }}
      >
        {REASONS.map((key) => (
          <option key={key} value={key}>{t(key)}</option>
        ))}
      </Select>
      {reason === "reason_other" && (
        <Textarea label={<>{t("reason_text")} <OptionalMark /></>} value={other} maxLength={SHARED.order_note_max} onChange={(/** @type {any} */ e) => setText({ reason, other: e.target.value })} />
      )}
      {canMark && (
        <fieldset className="space-y-1" data-testid="decline-sold-out">
          <legend className="font-medium text-text">{t("sold_out_title")}</legend>
          <p className="text-sm text-fg-muted">{t("sold_out_help")}</p>
          <div className="flex flex-col">
            {choices.dishes.map((d) => (
              <Checkbox key={d.id} checked={gone.has(`p:${d.id}`)} onChange={() => toggle(`p:${d.id}`)}>
                {d.name}
              </Checkbox>
            ))}
            {choices.addOns.map((o) => (
              <Checkbox key={o.id} checked={gone.has(`o:${o.id}`)} onChange={() => toggle(`o:${o.id}`)}>
                {t("sold_out_add_on", { name: o.name, group: o.group })}
              </Checkbox>
            ))}
          </div>
        </fieldset>
      )}
    </FormDialog>
  );
}

/** @param {{ slots: any[], value: string, onChange: (value: string) => void, dayOnly?: boolean }} props
 *   dayOnly: a day order (MEH-4012), whose hour is agreed, or a parcel, which has none. */
function SlotSelect({ slots, value, onChange, dayOnly = false }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const locale = useLocale();
  return (
    <Select label={t("propose_slot")} value={value} onChange={(/** @type {any} */ e) => onChange(e.target.value)}>
      <option value="">{t("propose_same_slot")}</option>
      {slots.map((slot) => (
        <option key={`${slot.fulfilment}-${slot.start}`} value={slot.start}>
          {dayOnly ? dayLabel(slot.start, locale) : `${dayLabel(slot.start, locale)} \u2066${hhmm(slot.start)}–${hhmm(slot.end)}\u2069`}
        </option>
      ))}
    </Select>
  );
}

/** @param {{ order: any, slots: any[] | null, readSlots?: () => unknown, onClose: () => void, onDone: (order: any) => void }} props
 *   slots: null when the read failed; `readSlots` reads them again. */
export function ProposeDialog({ order, slots, readSlots, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const tSheet = useTranslations("producer.detail.order_sheet"); // the same words as the order the business adds
  const tPayments = useTranslations("dashboard.producer.orders.payments");
  // The slot is not kept: it may be gone by the next time.
  const [{ total, note }, setText, forget] = useKeptDraft(`order-propose:${order.id}`, { total: "", note: "" });
  const [busy, error, run] = useAction({ order, onDone, forget });
  const [slot, setSlot] = useState("");
  const [local, setLocal] = useState(/** @type {string|null} */ (null));
  const [handover, setHandover] = useState("");
  // MEH-4012: the buyer's yes confirms a day order, so the hour goes with it.
  const dayOrder = Boolean(order.time_coordinated);
  // MEH-4389: a custom request is answered with a price, and only with one.
  const custom = Boolean(order.is_custom);
  // MEH-4467: its delivery has no fee of its own, so the price is all she pays.
  const customPrice = order.fulfilment === "delivery" ? "price_total_delivery" : "price_total";
  const sameKind = (slots ?? []).filter((item) => item.fulfilment === order.fulfilment);
  // MEH-4821: no other time is open, so a new sum is all there is to propose:
  // no list that holds only «no change», and the sum is not «optional».
  const sumOnly = custom || (slots !== null && sameKind.length === 0);
  const proposeTotal = sumOnly ? "propose_total_only" : "propose_total";
  const totalLabel = custom ? customPrice : proposeTotal;
  const submit = () => {
    const agorot = agorotFromInput(total);
    if (sumOnly && !(agorot > 0)) return setLocal(t("price_needed"));
    if (!slot && agorot === null) return setLocal(t("propose_needs_change"));
    // MEH-4467: a sum that cannot be read is said, never sent as «no new sum».
    if (Number.isNaN(agorot)) return setLocal(tPayments("amount_invalid"));
    setLocal(null);
    const body = { note: note.trim(), slot_start: slot || null, total_agorot: agorot };
    return run({ action: "propose-change", body: dayOrder && handover ? { ...body, handover_from: handover } : body });
  };
  return (
    <FormDialog id="order-propose-dialog" title={t(custom ? "price_title" : "propose_title")} submitLabel={t(custom ? "price" : "send_proposal")} busy={busy} error={local ?? error} onClose={onClose} onSubmit={submit}>
      {!custom && (slots === null
        ? <ListLoadError inline message={t("slots_failed")} onRetry={readSlots} testId="order-propose-slots-error" />
        : sameKind.length > 0 && <SlotSelect slots={sameKind} value={slot} onChange={setSlot} dayOnly={dayOrder || order.fulfilment === "shipping"} />)}
      {dayOrder && (
        <TimeOfDaySelect label={tSheet("handover_time")} value={handover} onChange={setHandover} optional required testId="order-propose-handover-time" />
      )}
      <Input label={t(totalLabel)} startAdornment={MARKET.currencySymbol} inputMode="decimal" value={total} required={sumOnly}
        onChange={(/** @type {any} */ e) => setText({ total: e.target.value, note })} data-testid="order-propose-total" />
      <Textarea label={t(custom ? "price_note" : "propose_note")} required value={note} maxLength={SHARED.order_note_max} onChange={(/** @type {any} */ e) => setText({ total, note: e.target.value })} />
    </FormDialog>
  );
}

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
export function HandedDialog({ order, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const [busy, error, run] = useAction({ order, onDone });
  const [code, setCode] = useState("");
  const submit = () => run({ action: "handed", body: code.trim() ? { pickup_code: code.trim() } : {} });
  return (
    <FormDialog id="order-handed-dialog" title={t("handed")} submitLabel={t("handed")} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <Input label={t("pickup_code")} inputMode="numeric" dir="ltr" maxLength={SHARED.pickup_code_digits} value={code} onChange={(/** @type {any} */ e) => setCode(e.target.value)} />
    </FormDialog>
  );
}

/**
 * MEH-4467: a parcel goes out to nobody face to face, so there is no code; it
 * may have a tracking number, which can also be added later (OrderTracking.jsx).
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function ParcelLeftDialog({ order, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders");
  const practice = useInPractice();
  const [busy, error, run] = useAction({ order, onDone });
  const [number, setNumber] = useState("");
  const submit = () => run({ action: "handed", body: number.trim() ? { tracking_number: number.trim() } : {} });
  const title = t(`status.${PARCEL_LEFT}`);
  return (
    <FormDialog id="order-parcel-sent-dialog" title={title} submitLabel={title} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      {SHARED.order_shipped_live && order.source !== "owner" && <p className="text-sm text-fg-muted">{t("tracking.lead")}</p>}
      {!practice && (
        <Input label={<>{t("tracking.label")} <OptionalMark /></>} dir="ltr" autoComplete="off" spellCheck={false} maxLength={SHARED.tracking_number_max} value={number} onChange={(/** @type {any} */ e) => setNumber(e.target.value)} />
      )}
    </FormDialog>
  );
}

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
export function CancelDialog({ order, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const [note, setNote, forget] = useKeptDraft(`order-cancel:${order.id}`, "");
  const [busy, error, run] = useAction({ order, onDone, forget });
  const submit = () => run({ action: "cancel", body: note.trim() ? { note: note.trim() } : {} });
  return (
    <FormDialog id="order-cancel-dialog" title={t("cancel_title")} submitLabel={t("cancel")} danger busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      {/* MEH-4200: the site sends nothing about an order the business added. */}
      {order.source !== "owner" && <p className="text-sm text-fg-muted">{t("cancel_lead")}</p>}
      <Textarea label={t("cancel_note")} value={note} maxLength={SHARED.order_note_max} onChange={(/** @type {any} */ e) => setNote(e.target.value)} />
    </FormDialog>
  );
}

/**
 * MEH-3976: «הלקוח לא הגיע» closes the order for good, and two in 90 days
 * stop that phone from ordering on the site, so it asks first. A mark by the
 * order staff only closes the order (MEH-4467), so they read just that.
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function NoShowDialog({ order, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const user = useOptionalAuth()?.user;
  const byStaff = !!user?.staff_of && user.role !== "producer";
  const [busy, error, run] = useAction({ order, onDone });
  return (
    <FormDialog
      id="order-no-show-dialog"
      title={t("no_show_title")}
      submitLabel={t("no_show_confirm")}
      danger
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => run({ action: "no-show" })}
    >
      {/* MEH-4200: an added order never counts against the phone. */}
      <p className="text-sm text-fg-muted">
        {t(order.source === "owner" || byStaff ? "no_show_lead_manual" : "no_show_lead")}
        {order.source !== "owner" && !byStaff && SHARED.buyer_reports_open && ` ${t("no_show_contest")}`}
      </p>
    </FormDialog>
  );
}
