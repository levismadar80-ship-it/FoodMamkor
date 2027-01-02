// @ts-check
"use client";

/**
 * Module:   OrderActions
 * Purpose:  The buttons an order's status offers the business, and the one
 *           dialog a button opens. A button with nothing to ask (confirm a
 *           fixed-price order, «מוכנה לאיסוף», «הלקוח לא הגיע») posts at once.
 * Touches:  POST /producers/me/product-orders/{id}/{action} via lib/product-orders.
 * Does NOT: decide legality — the server's state machine does. «הלקוח לא
 *           הגיע» shows only after the slot ended, because the server refuses
 *           it before then.
 * History:  Refs MEH-3962 (split between the card and «עוד», 26/12/2026);
 *           MEH-3316 (creation; stage 4 of MEH-3216); MEH-4389 («שליחת מחיר»
 *           on a custom request); MEH-4770 (undo a mistaken «לא הגיע»)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import { showToast } from "@/lib/toast";
import InlineMessage from "@/components/ui/InlineMessage";
import { detailToMessage } from "@/lib/errors";
import { PRACTICE_ACTIONS, useInPractice, useOrderAct } from "@/lib/practice-order";  // MEH-4882
import { isParcel, PARCEL_LEFT, statusWord } from "@/lib/parcel";  // MEH-4467
import { handoverOf, offeredSlots } from "@/lib/product-orders";
import { useHandedLine } from "./HandedMoment";
import {
  CancelDialog,
  NoShowDialog,
  ParcelLeftDialog,
  ConfirmWeighedDialog,
  DeclineDialog,
  HandedDialog,
  ProposeDialog,
} from "./OrderDialogs";

/**
 * Which buttons a status offers, in display order. `dialog` names the form a
 * button opens; without it the button posts `action` directly.
 * @param {any} order
 * @param {Date} now
 */
export function buttonsFor(order, now) {
  const ended = new Date(handoverOf(order).end) <= now; // MEH-4012: the agreed hour
  const pickup = order.fulfilment === "pickup";
  // MEH-4293: a parcel is not collected, so «לא הגיעו» never fits it.
  const noShow = ended && order.fulfilment !== "shipping";
  switch (order.status) {
    case "pending":
      // MEH-4389: a custom request has no price yet; the server refuses
      // «אישור» on it, so the answer is a price the buyer accepts.
      if (order.is_custom) {
        return [
          { key: "price", dialog: "propose", primary: true },
          { key: "decline", dialog: "decline" },
        ];
      }
      return [
        // MEH-4012: a day order opens the dialog too, for the agreed hour.
        { key: "confirm", dialog: order.has_estimate || handoverOf(order).open ? "confirm" : null, action: "confirm", primary: true },
        { key: "propose", dialog: "propose" },
        { key: "decline", dialog: "decline" },
      ];
    case "change_proposed":
      return [{ key: "cancel", dialog: "cancel" }];
    case "confirmed":
      // «מוכנה לאיסוף» is approved copy for a pickup; a delivery goes
      // straight to «נמסר ללקוח», a parcel to «החבילה נשלחה».
      return [
        ...(pickup ? [{ key: "ready", action: "ready", primary: true }] : []),
        { key: "handed", dialog: "handed", primary: !pickup },
        ...(noShow ? [{ key: "no_show", dialog: "no_show" }] : []),
        { key: "cancel", dialog: "cancel" },
      ];
    case "ready":
      return [
        { key: "handed", dialog: "handed", primary: true },
        ...(noShow ? [{ key: "no_show", dialog: "no_show" }] : []),
        { key: "cancel", dialog: "cancel" },
      ];
    case "no_show":
      // MEH-4770: marked by mistake. One tap, no dialog: it can be marked again.
      // A site order with no phone is of a deleted account: it stays closed.
      return order.customer_phone || order.source === "owner"
        ? [{ key: "undo_no_show", action: "undo-no-show" }]
        : [];
    default:
      return [];
  }
}

/**
 * Where a button sits on the card (Sapir 26/12, too many buttons at once):
 * "next" is always in view; "rest" and "cancel" wait under «עוד». Only an
 * approved order has a step to skip to («נמסרה ללקוח»), and from the
 * hour the customer is due every way to close it is in view.
 * @param {{ key: string, primary?: boolean }} button @param {any} order @param {Date} now
 * @returns {"next" | "rest" | "cancel"}
 */
function partOf(button, order, now) {
  if (button.key === "cancel") return "cancel";
  const here = new Date(handoverOf(order).start) <= now;
  return order.status !== "confirmed" || button.primary || here ? "next" : "rest";
}

/** The buttons of one part of the card. @param {any} order @param {"next" | "rest" | "cancel"} part */
function buttonsIn(order, part) {
  const now = new Date();
  return buttonsFor(order, now).filter((button) => partOf(button, order, now) === part);
}

// Design pass 10/12: cancelling ends the order, so it is not one more pill
// beside the next step. A quieter text button in the danger tone, at the end
// of the row; its dialog still asks first.
const CANCEL_CLASS = "!text-danger-700 hover:!text-danger-800";

/** @param {{ open: string|null, order: any, slots: any[] | null, readSlots: () => unknown, close: () => void, done: (order: any) => void }} props */
function OpenDialog({ open, order, slots, readSlots, close, done }) {
  const common = { order, onClose: close, onDone: done };
  if (open === "confirm") return <ConfirmWeighedDialog {...common} />;
  if (open === "decline") return <DeclineDialog {...common} />;
  if (open === "propose") return <ProposeDialog {...common} slots={slots} readSlots={readSlots} />;
  if (open === "handed") return isParcel(order) ? <ParcelLeftDialog {...common} /> : <HandedDialog {...common} />;
  if (open === "cancel") return <CancelDialog {...common} />;
  if (open === "no_show") return <NoShowDialog {...common} />;
  return null;
}

/**
 * @param {{ order: any, onChanged: (order: any) => void, inWaiting?: boolean, part?: "next" | "rest" | "cancel", children?: import("react").ReactNode }} props
 *   children: what shares the row of the next step (the contact icons).
 */
export default function OrderActions({ order, onChanged, inWaiting = false, part = "next", children = null }) {
  const t = useTranslations("dashboard.producer.orders.actions");
  const tStatus = useTranslations("dashboard.producer.orders.status");
  const [open, setOpen] = useState(/** @type {string|null} */ (null));
  const [busy, setBusy] = useState(/** @type {string|null} */ (null));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  // null = the read failed: the form says so, never an empty list of times.
  const [slots, setSlots] = useState(/** @type {any[] | null} */ ([]));
  const act = useOrderAct();
  const practice = useInPractice();
  const line = useHandedLine();
  const buttons = buttonsIn(order, part).filter((b) => !practice || PRACTICE_ACTIONS.includes(b.key));
  if (buttons.length === 0 && !children) return null;

  // The order moves to another list, so a line says where it is now. The
  // waiting list has its own line for an approval (OrdersWaiting), the board's
  // lists one for an order handed over (HandedMoment).
  const changed = (/** @type {any} */ updated) => {
    // MEH-4882: a practice order stays where it is, its status on the card, and
    // three quick steps piled three toasts over the closing buttons.
    const said = (inWaiting && updated.status === "confirmed") || (line && updated.status === "handed");
    if (!practice && !said) showToast.success(`${updated.customer_name}: ${tStatus(statusWord(updated))}`);
    onChanged(updated);
  };
  const done = (/** @type {any} */ updated) => {
    setOpen(null);
    changed(updated);
  };
  const readSlots = async () => setSlots(await offeredSlots(order.producer_id).catch(() => /* null: the propose dialog shows no offered slots; lib/api.js reported a 5xx */ null));
  const press = async (/** @type {any} */ button) => {
    if (busy) return undefined;
    setError(null);
    if (button.dialog === "propose" && !order.is_custom) {
      setBusy(button.key);
      await readSlots();
      setBusy(null);
    }
    if (button.dialog) return setOpen(button.dialog);
    setBusy(button.key);
    try {
      changed(await act(order.id, button.action));
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("failed"));
    } finally {
      setBusy(null);
    }
    return undefined;
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2" data-testid={part === "next" ? "order-actions" : `order-actions-${part}`}>
        {buttons.map((button) => (
          <Button
            key={button.key}
            size="sm"
            variant={part !== "next" ? "text" : button.primary ? "primary" : "outlined"}
            className={button.key === "cancel" ? CANCEL_CLASS : part === "next" && button.primary ? "flex-auto" : undefined}
            loading={busy === button.key}
            onClick={() => press(button)}
            data-testid={`order-action-${button.key}`}
          >
            {button.key === "handed" && isParcel(order) ? tStatus(PARCEL_LEFT) : t(button.key)}
          </Button>
        ))}
        {children}
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <OpenDialog open={open} order={order} slots={slots} readSlots={readSlots} close={() => setOpen(null)} done={done} />
    </div>
  );
}
