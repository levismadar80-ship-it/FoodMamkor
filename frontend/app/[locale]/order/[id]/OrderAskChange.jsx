// @ts-check
"use client";

/**
 * Module:   OrderAskChange
 * Purpose:  After the business approved the order, the buyer asks for another
 *           time or another address: the button's dialog, and on the page
 *           where the request stands (waiting, accepted, declined).
 * Touches:  lib/order-ask-change.js (POST /product-orders/status/change-options
 *           and /ask-change).
 * Does NOT: change the order: until the business answers it stays as it was.
 *           Does NOT touch the products («לשנות את ההזמנה», ChangeDialog) or
 *           offer another city: the delivery fee is the city's.
 * Related:  OrderStatusClient.jsx (draws both), components/public/OrderSheetSlots.jsx,
 *           components/dashboard/orders/OrderChangeRequest.jsx (the other side)
 * History:  MEH-4467 (creation; Sapir 29/12/2026)
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import OrderAddressFields from "@/components/public/OrderAddressFields";
import { SlotChoice } from "@/components/public/OrderSheetSlots";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonRows } from "@/components/Skeleton";
import { fullAddress } from "@/lib/address-line";
import { isolate } from "@/lib/bidi";
import { detailToMessage } from "@/lib/errors";
import { askChange, askableParts, changeOptions, requestedTime } from "@/lib/order-ask-change";

/**
 * `sentNow`: she just sent it. The button she pressed is gone, so the focus
 * (and the screen) moves to what was said instead of falling to the page top.
 * @param {{ order: any, sentNow?: boolean }} props
 */
export function ChangeRequestNote({ order, sentNow = false }) {
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    if (sentNow) box.current?.focus();
  }, [sentNow]);
  const t = useTranslations("order_status.ask_change");
  const locale = useLocale();
  const asked = order.change_request;
  if (!asked) return null;
  if (asked.status !== "waiting") {
    return <p className="font-medium text-text" data-testid="order-change-request" data-state={asked.status}>{t(asked.status)}</p>;
  }
  const time = requestedTime(order, asked, locale);
  return (
    <div ref={box} tabIndex={-1} className="scroll-mt-24 rounded-md bg-background-alt p-3 text-text outline-none" data-testid="order-change-request" data-state="waiting">
      <p>{t("waiting")}</p>
      {time && <p className="mt-1 text-sm text-fg-muted">{t("asked_time", { when: time })}</p>}
      {asked.address && <p className="mt-1 text-sm text-fg-muted">{t("asked_address")}</p>}
    </div>
  );
}

/** What she can ask for now, read when the dialog opens. @param {() => object} refOf */
function useOptions(refOf) {
  const [options, setOptions] = useState(/** @type {{ slots: any[], address: boolean } | null} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const t = useTranslations("order_status");
  const failed = t("failed");
  const read = useCallback(
    () =>
      changeOptions(refOf())
        .then((next) => {
          setOptions(next);
          setError(null);
        })
        .catch((/** @type {any} */ err) => setError(detailToMessage(err?.response?.data?.detail) || failed)),
    [refOf, failed],
  );
  useEffect(() => {
    void read();
  }, [read]);
  return { options, error, read };
}

/**
 * @param {{ order: any, options: { slots: any[], address: boolean }, busy: boolean, error: string | null, onSend: (body: { slot_start?: string, delivery_address?: string }) => void, onClose: () => void }} props
 */
function AskForm({ order, options, busy, error, onSend, onClose }) {
  const t = useTranslations("order_status.ask_change");
  const tStatus = useTranslations("order_status");
  const tSheet = useTranslations("producer.detail.order_sheet");
  const parts = askableParts(order);
  const both = parts.time && options.address;
  const [wants, setWants] = useState({ time: !both, address: !both });
  const [slot, setSlot] = useState("");
  const [street, setStreet] = useState("");
  const [details, setDetails] = useState("");
  const address = fullAddress(street, details);
  const time = parts.time && wants.time;
  const place = options.address && wants.address;
  const body = { ...(time && slot ? { slot_start: slot } : {}), ...(place && address ? { delivery_address: address } : {}) };
  // Each part she opened is filled, and there is at least one.
  const ready = (time || place) && (!time || Boolean(slot)) && (!place || Boolean(address));
  const nothing = parts.time && !options.address && options.slots.length === 0;
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) onSend(body);
      }}
    >
      {both && (
        <div>
          <Checkbox checked={wants.time} onChange={(/** @type {any} */ e) => setWants({ ...wants, time: e.target.checked })} data-testid="order-ask-time">
            {t("time")}
          </Checkbox>
        </div>
      )}
      {time && options.slots.length > 0 && (
        <SlotChoice
          slots={options.slots}
          value={slot}
          onChange={setSlot}
          dayOnly={Boolean(order.time_coordinated)}
          dayHint={order.handover_start ? t("hour_kept") : undefined}
        />
      )}
      {time && options.slots.length === 0 && <p className="text-text" data-testid="order-ask-no-slots">{tSheet("no_slots")}</p>}
      {both && (
        <div>
          <Checkbox checked={wants.address} onChange={(/** @type {any} */ e) => setWants({ ...wants, address: e.target.checked })} data-testid="order-ask-address">
            {t("address")}
          </Checkbox>
        </div>
      )}
      {place && (
        <div className="space-y-3">
          <OrderAddressFields address={street} details={details} onAddress={setStreet} onDetails={setDetails} parcel={order.fulfilment === "shipping"} testId="order-ask-street">
            {order.delivery_city && <p className="text-sm text-fg-muted">{t("same_city", { city: isolate(order.delivery_city) })}</p>}
          </OrderAddressFields>
        </div>
      )}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <ActionRow>
        {!nothing && <Button type="submit" loading={busy} disabled={!ready} data-testid="order-ask-send">{t("send")}</Button>}
        <Button type="button" variant="outlined" onClick={onClose} disabled={busy} data-autofocus>{tStatus("back")}</Button>
      </ActionRow>
    </form>
  );
}

/** @param {{ order: any, refOf: () => object, onDone: (order: any) => void, onClose: () => void }} props */
export function AskChangeDialog({ order, refOf, onDone, onClose }) {
  const t = useTranslations("order_status.ask_change");
  const tStatus = useTranslations("order_status");
  const tA11y = useTranslations("a11y");
  const titleId = useId();
  // The page's own `refOf` is a new function on every render; the reads need one.
  const [ref] = useState(() => refOf);
  const { options, error: failed, read } = useOptions(ref);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const send = async (/** @type {object} */ body) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await askChange(ref(), body));
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) || tStatus("failed"));
      setBusy(false);
    }
  };
  return (
    <Dialog mobileSheet labelledBy={titleId} size="sm" onClose={onClose} testId="order-ask-dialog" dismissible={!busy}>
      <div className="space-y-4">
        <Heading level={2} size={4} id={titleId}>{t(askTitle(order))}</Heading>
        <p className="text-sm text-fg-muted">{t("lead")}</p>
        {!options && !failed && <SkeletonRows count={2} lines={1} rowClassName="py-1" className="" label={tA11y("loading")} />}
        {!options && failed && <ListLoadError inline message={failed} onRetry={read} testId="order-ask-load-error" />}
        {options && <AskForm order={order} options={options} busy={busy} error={error} onSend={send} onClose={onClose} />}
      </div>
    </Dialog>
  );
}

/** The button and the dialog's title name what this order can ask for. @param {any} order */
export function askTitle(order) {
  const { time, address } = askableParts(order);
  if (time && address) return "both";
  return time ? "only_time" : "only_address";
}
