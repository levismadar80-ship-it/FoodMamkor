// @ts-check
"use client";

/**
 * Module:   OrderPayments
 * Purpose:  MEH-3962 — on the business's order card, the payment log after
 *           Cake it: «שולמו 100 מתוך 320» (with the currency sign), what is left and by which day
 *           (the pickup day), each payment with a delete, and «הוספת תשלום».
 * Touches:  POST / DELETE /producers/me/product-orders/{id}/payments via
 *           lib/order-payments.js.
 * Does NOT: hold the «לסמן כשולם» mark (OrderPaidControl.jsx, which renders
 *           this): paying in full sets it on the server.
 * Related:  OrderPaymentForm.jsx, lib/order-payments.js
 * History:  MEH-3962 (creation, 09/12/2026)
 *           MEH-4467 (27/12/2026: a payment sent again after a lost answer is one)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Trash } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import InlineMessage from "@/components/ui/InlineMessage";
import { detailToMessage } from "@/lib/errors";
import { canMarkPaid } from "@/lib/order-paid";
import { addOrderPayment, deleteOrderPayment, leftAgorot, paidAgorot } from "@/lib/order-payments";
import { dayLabel, israelDay, shekelsText, toPayAgorot } from "@/lib/product-orders";
import { answerLost } from "@/lib/send-once";
import { showToast } from "@/lib/toast";
import { useAskFirst } from "@/lib/use-ask-first";
import useIsraelToday from "@/lib/use-israel-today";

import OrderPaymentForm from "./OrderPaymentForm";

/** «9.12» from an ISO day. @param {string} iso */
const shortDay = (iso) => {
  const [, month, day] = iso.split("-");
  return `${Number(day)}.${Number(month)}`;
};

/** @param {{ order: any, today: string }} props */
function Progress({ order, today }) {
  const t = useTranslations("dashboard.producer.orders.payments");
  const left = leftAgorot(order);
  const pickup = israelDay(order.slot_start);
  return (
    <p className="text-sm" data-testid="order-payments-progress">
      {t("progress", { paid: shekelsText(paidAgorot(order)), total: shekelsText(toPayAgorot(order)) })}
      {left > 0 && !order.paid_at && (
        <span className="block text-fg-muted" data-testid="order-payments-left">
          {pickup && pickup >= today
            ? t("left_until", { left: shekelsText(left), day: dayLabel(order.slot_start) })
            : t("left", { left: shekelsText(left) })}
        </span>
      )}
    </p>
  );
}

/** @param {{ payment: any, busy: boolean, onDelete: () => Promise<unknown> }} props */
function PaymentRow({ payment, busy, onDelete }) {
  const t = useTranslations("dashboard.producer.orders.payments");
  const tMethods = useTranslations("dashboard.producer.payment_info.methods");
  const text = t("row", {
    amount: shekelsText(payment.amount_agorot),
    method: tMethods(payment.method),
    date: shortDay(payment.paid_on),
  });
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  return (
    <li className="flex items-center justify-between gap-2 text-sm" data-testid="order-payment-row">
      <span>{text}</span>
      <IconButton
        label={t("delete")}
        busy={busy}
        onClick={() => ask({ title: tAsk("payment.title"), body: tAsk("payment.body", { payment: text }), confirm: t("delete"), run: onDelete })}
        className="flex items-center justify-center w-11 h-11 rounded-full text-fg-muted"
        data-testid="order-payment-delete"
      >
        <Trash size={16} aria-hidden="true" />
      </IconButton>
      {question}
    </li>
  );
}

/** Runs one save or delete: busy while it runs, the server's error after.
 * @param {(order: any) => void} onChanged */
function usePaymentCall(onChanged) {
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** @param {() => Promise<any>} call @param {string} [lost] what to say when no answer came */
  const run = async (call, lost) => {
    setBusy(true);
    setError("");
    try {
      onChanged(await call());
      return true;
    } catch (error_) {
      const response = /** @type {any} */ (error_)?.response;
      setError(detailToMessage(response?.data?.detail) || (lost && answerLost(response) ? lost : tActions("failed")));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/**
 * The key of each payment whose answer has not come. The same amount, method and
 * day on the same order is the same payment, also after the card was closed,
 * for as long as the order shows the same logged payments. Once it shows
 * another one, the lost send was saved and the next is a payment of its own.
 * A reload needs none: the order comes back with the payment if it was saved.
 * @type {Map<string, string>}
 */
const unanswered = new Map();

/** @param {string} orderId @param {any[]} logged */
function paymentKeys(orderId, logged) {
  /** @param {object} payment */
  const textOf = (payment) => JSON.stringify([orderId, logged.map((one) => one.id), payment]);
  return {
    /** @param {object} payment */
    keyOf: (payment) => {
      const text = textOf(payment);
      const key = unanswered.get(text) ?? crypto.randomUUID();
      unanswered.set(text, key);
      return key;
    },
    /** @param {object} payment */
    settle: (payment) => unanswered.delete(textOf(payment)),
  };
}

/** @param {{ order: any, onChanged: (order: any) => void }} props */
export default function OrderPayments({ order, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.payments");
  const tSettings = useTranslations("dashboard.producer.orders.settings");
  const today = useIsraelToday();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = usePaymentCall(onChanged);
  const logged = order.payments ?? [];
  const { keyOf, settle } = paymentKeys(order.id, logged);

  return (
    <div className="space-y-2" data-testid="order-payments">
      {/* Marked paid: no «הוספת תשלום»; a payment can still be deleted. */}
      {logged.length > 0 && (
        <>
          <Progress order={order} today={today} />
          <ul className="space-y-1">
            {logged.map((/** @type {any} */ payment) => (
              <PaymentRow key={payment.id} payment={payment} busy={busy} onDelete={() => run(() => deleteOrderPayment(order.id, payment.id))} />
            ))}
          </ul>
        </>
      )}
      {open && (
        <OrderPaymentForm
          orderId={order.id}
          left={leftAgorot(order)}
          busy={busy}
          onCancel={() => setOpen(false)}
          onSave={async (payment) => {
            const sent = { ...payment, idempotency_key: keyOf(payment) };
            if (!(await run(() => addOrderPayment(order.id, sent), t("no_answer")))) return;
            settle(payment);
            setOpen(false);
            showToast.success(tSettings("saved"));
          }}
        />
      )}
      {!open && !order.paid_at && canMarkPaid(order) && (
        <Button variant="text" size="sm" onClick={() => setOpen(true)} data-testid="order-payment-add">
          {t("add")}
        </Button>
      )}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
