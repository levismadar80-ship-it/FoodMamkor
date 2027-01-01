// @ts-check
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import ShareCodeButton from "@/components/ui/ShareCodeButton";
import { shareCodeText } from "@/lib/rescue-share-text";
import PrepayButton from "@/components/ui/PrepayButton";

import { bagDay, rescueCancelText, pickupEnds, shekels } from "@/lib/rescue";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import Pressable from "@/components/ui/Pressable";
import { bloomOnShow } from "@/lib/bloom-on-show";
import { RESCUE_ORDER_HELD_STATUSES } from "@/lib/server-lists";

/**
 * Module:   RescueConfirmation
 * Purpose:  What a buyer sees the moment a bag is reserved — the 4-digit code
 *           they read out at the counter, what to pay there, and until when
 *           cancelling is free.
 * Does NOT: take payment or count down. The money changes hands at the
 *           counter, or through the business's own link (MEH-3895), and the
 *           reservation does not expire (03/11 ruling, which removed the
 *           10-minute hold).
 *           It also does NOT promise an SMS — nothing in this stack sends one,
 *           so the copy says «אומרים בקופה» and stops there.
 * Related:  app/[locale]/rescue/[offerId]/RescueOfferAction.jsx (the bag page
 *           reserves, then renders this; MEH-3586)
 * History:  MEH-4467 (`order.prepay_timing`: a paid deposit keeps its balance) ·
 *           MEH-3897 (the business's «סמן כשולם»: `order.paid_at` swaps the
 *           pay button for «בית העסק אישר…» and the price for «שולם מראש») ·
 *           MEH-2648 (creation) · MEH-2737 (cancel asks first; past the
 *           cutoff the terms say it can no longer be cancelled) · MEH-3704
 *           (send the code to a friend; `place` = the business and the
 *           pickup address, which the order itself does not carry) · MEH-3895
 *           (`prepay` = the business's own prepay link and its timing)
 */
/**
 * Which payment line this reservation shows, here and in the message to a friend.
 * @param {any} order
 * @param {{ link: string | null, timing: string | null } | null} prepay
 */
function rescuePaymentLines(order, prepay) {
  // MEH-3897: once the business marked the payment received, the pay button
  // gives way to a line saying so — paying twice is the mistake to prevent.
  // Only on a live order: a cancelled or no-show one is a refund, not a payment.
  const paidConfirmed = Boolean(order.paid_at) && RESCUE_ORDER_HELD_STATUSES.includes(order.status);
  const hasPrepay = Boolean(prepay?.link) && order.status === "reserved";
  const showPrepay = hasPrepay && !paidConfirmed;
  // A deposit is part of the price; the rest is still paid at the counter,
  // so the line says the bag's price and where the rest goes.
  // MEH-3897: a marked order drives the price line by itself — handed, or
  // after the business removed its link — so a paid bag never falls back to
  // «לשלם בקופה». Only a deposit keeps the counter line.
  // MEH-4467: the reservation's own terms decide, not what the business asks
  // for today.
  const timing = order.prepay_timing || prepay?.timing;
  const deposit = timing === "deposit";
  const payDeposit = (hasPrepay || paidConfirmed) && deposit;
  const payAhead = !payDeposit && (paidConfirmed || (hasPrepay && timing === "advance"));
  // MEH-4467: asked to pay ahead, and the business took its link away since.
  // She may have paid already, so the line never asks for the whole price.
  const payRest = order.status === "reserved" && !hasPrepay && !paidConfirmed && Boolean(order.prepay_timing);
  /** @type {"pay" | "pay_ahead" | "paid_ahead" | "pay_deposit" | "pay_rest"} */
  let priceKey = "pay";
  if (payAhead) priceKey = paidConfirmed ? "paid_ahead" : "pay_ahead";
  else if (payDeposit) priceKey = "pay_deposit";
  else if (payRest) priceKey = "pay_rest";
  // Until the business marks the deposit, the friend can't be told it was paid.
  const friendPays = priceKey === "pay_deposit" && !paidConfirmed ? "pay_rest" : priceKey;
  return { paidConfirmed, showPrepay, deposit, payDeposit, timing, priceKey, friendPays };
}

/**
 * @param {{ order: any, onCancel?: any, cancelling?: boolean, place?: any,
 *   prepay?: { link: string | null, timing: string | null } | null,
 *   children?: import("react").ReactNode, justReserved?: boolean }} props justReserved: in this visit, a moment ago
 */
export default function RescueConfirmation({ order, onCancel, cancelling = false, place = null, prepay = null, children = null, justReserved = false }) {
  const now = useNow(); // MEH-3987: never the clock in a component body
  const day = useIsraelToday(); // MEH-3805: «מחר» turns into «היום» at midnight
  const t = useTranslations("rescue");
  if (!order) return null;

  // The whole reservation, as the emails say it (an order may hold two bags).
  const price = shekels(order.price_agorot * (order.qty ?? 1));
  const cancelUntil = rescueCancelText(order.cancel_until, t, day); // MEH-3702
  const ends = pickupEnds(order);
  const started = order.pickup_start ? new Date(order.pickup_start) <= now : false;
  // MEH-2694: once the bag is handed, or the cancel cutoff has passed, the API
  // refuses a cancel (409), so the button would be a tap that can only fail.
  const handed = order.status === "handed";
  // Allow-list, not "not handed": only a reserved order can be cancelled.
  // The terms line stays past the cutoff because it also carries the no-show
  // rule, which still applies until the bag is collected.
  const cancellable =
    order.status === "reserved" &&
    (!order.cancel_until || new Date(order.cancel_until) > now);
  const { paidConfirmed, showPrepay, deposit, payDeposit, timing, priceKey, friendPays } = rescuePaymentLines(order, prepay);
  const when = ends
    ? t(bagDay(order.date, day) === "tomorrow" ? "row.pickup_tomorrow" : "row.pickup", ends)
    : null;

  return (
    <div
      data-testid="rescue-confirmation"
      className="border border-primary/20 bg-background rounded-md px-4 py-5 text-center"
    >
      <p className="font-body-sm text-sm text-text">{t(handed ? "confirm.title_handed" : "confirm.title")}</p>

      {/* A handed bag has no code left to say and nothing to pay at the counter. */}
      {!handed && (
      <>

      {/* 56px, LTR: the code is digits and must not render reversed, and it is
          read aloud across a counter — it is the largest thing on the screen
          on purpose. */}
      <p
        dir="ltr"
        ref={justReserved ? bloomOnShow : undefined}
        data-testid="rescue-confirmation-code"
        className="font-headline-md font-bold text-text tracking-[0.2em] mt-2"
        style={{ fontSize: "56px", lineHeight: 1.1 }}
      >
        {order.pickup_code}
      </p>

      <p className="font-body-sm text-sm text-fg-muted mt-1" data-testid="rescue-confirmation-say">
        {t("confirm.say_at_counter")}
      </p>
      </>
      )}

      {price !== null && (!handed || (paidConfirmed && !payDeposit)) && (
        <p className="font-headline-md text-base font-bold text-text mt-3" data-testid="rescue-confirmation-price">
          {t(`confirm.${priceKey}`, { price })}
        </p>
      )}

      {ends && !handed && (
        <p className="font-body-sm text-sm text-text mt-1" data-testid="rescue-confirmation-window">
          {/* MEH-3702: a bag for tomorrow says so; today's keeps the bare window. */}
          {when}
        </p>
      )}

      {cancelUntil && !handed && (
        <p className="font-body-sm text-sm text-fg-muted mt-2" data-testid="rescue-confirmation-terms">
          {/* MEH-2737: past the cutoff, never a time that has already gone by. */}
          {order.status === "reserved" && !cancellable
            ? t("confirm.terms_no_cancel")
            : t("confirm.terms", { cancel_until: cancelUntil })}
        </p>
      )}

      {/* MEH-3895: only while the bag waits — once handed or cancelled there is
          nothing left to pay for. */}
      {paidConfirmed && (
        <p className="mt-4 font-body-sm text-sm text-primary font-semibold" data-testid="rescue-paid-confirmed">
          {t(deposit ? "confirm.paid_deposit_confirmed" : "confirm.paid_confirmed")}
        </p>
      )}
      {showPrepay && (
        <div className="mt-4">
          <PrepayButton link={prepay.link} timing={timing} code={order.pickup_code} testId="rescue-prepay" />
        </div>
      )}

      {/* Three steps, and the last is disabled until the window opens: before
          pickup_start there is nothing to have collected. */}
      <ol className="flex items-center justify-center gap-2 mt-4 font-body-sm text-sm" data-testid="rescue-confirmation-steps">
        <li className="text-text font-semibold">{t("confirm.step_reserved")}</li>
        <li aria-hidden="true" className="text-fg-muted">·</li>
        <li className={started || handed ? "text-text font-semibold" : "text-fg-muted"}>{t("confirm.step_collect")}</li>
        <li aria-hidden="true" className="text-fg-muted">·</li>
        <li className={handed ? "text-text font-semibold" : "text-fg-muted"} data-testid="rescue-confirmation-step-done">
          {t("confirm.step_done")}
        </li>
      </ol>

      {/* MEH-3704: only while the bag waits at the counter. Once handed or
          cancelled there is nothing for a friend to collect. */}
      {order.status === "reserved" && (
        <div className="mt-4">
          <ShareCodeButton
            text={shareCodeText(
              { code: order.pickup_code, business: place?.name, when, address: place?.address, price: price === null ? null : String(price), pays: friendPays },
              t,
            )}
          />
        </div>
      )}

      {children}

      {onCancel && cancellable && <CancelBag onCancel={onCancel} cancelling={cancelling} />}
    </div>
  );
}

/**
 * MEH-2737: the cancel link asks before it acts — one stray tap used to give
 * the bag away with no way back.
 * @param {{ onCancel: () => any, cancelling: boolean }} props
 */
function CancelBag({ onCancel, cancelling }) {
  const t = useTranslations("rescue");
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <div
        role="group"
        aria-labelledby="rescue-cancel-ask-title"
        data-testid="rescue-cancel-ask"
        className="mt-4 border-t border-border pt-3"
      >
        <p id="rescue-cancel-ask-title" className="font-body-sm text-sm font-semibold text-text">
          {t("confirm.cancel_ask_title")}
        </p>
        <p className="font-body-sm text-sm text-fg-muted mt-1">{t("confirm.cancel_ask_body")}</p>
        <ActionRow className="mt-3 sm:mx-auto">
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              // The question closes once the attempt is over: on success
              // this whole card goes, on a refusal the reason shows under
              // it and a second «כן» would only be refused again.
              await onCancel();
              setAsking(false);
            }}
            busy={cancelling}
            data-testid="rescue-cancel-yes"
          >
            {t("confirm.cancel_yes")}
          </Button>
          <Button
            variant="outlined"
            size="sm"
            onClick={() => setAsking(false)}
            disabled={cancelling}
            data-testid="rescue-cancel-no"
          >
            {t("confirm.cancel_no")}
          </Button>
        </ActionRow>
      </div>
    );
  }
  return (
    <Pressable
      type="button"
      onClick={() => setAsking(true)}
      disabled={cancelling}
      data-testid="rescue-confirmation-cancel"
      tapArea
      className="mt-4 font-body-sm text-sm text-fg-muted underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
    >
      {t("confirm.cancel")}
    </Pressable>
  );
}
