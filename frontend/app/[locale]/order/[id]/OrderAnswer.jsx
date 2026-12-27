// @ts-check
"use client";

/**
 * Module:   OrderAnswer
 * Purpose:  MEH-3180 — on the buyer's order page, one short question about how
 *           the order ended: «הגעתי» on an order marked «לא הגיע», «קיבלתי» or
 *           not once its time has passed. The server sends the answers an order
 *           takes (`answer_options`); an empty list draws nothing.
 * Does NOT: change the order's status or decide which answers fit
 *           (backend services/product_order_buyer_answer.py does), or send the
 *           request itself — OrderStatusClient's `run` does, one at a time.
 * Related:  ./OrderStatusClient.jsx, lib/buyer-order.js (reportOrder).
 * History:  MEH-3180 (creation, 24/12/2026).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";

const ASK = new Map([
  ["no_show", "ask_no_show"],
  ["cancelled", "ask_cancelled"],
]);

const focusIt = (/** @type {HTMLElement | null} */ el) => el?.focus();

/** @param {{ order: any, busy: boolean, onAnswer: (answer: string) => Promise<boolean> }} props */
export default function OrderAnswer({ order, busy, onAnswer }) {
  const t = useTranslations("order_status.answer");
  const [changing, setChanging] = useState(false);
  const [answered, setAnswered] = useState(false);
  /** @type {string[]} */
  const options = order.answer_options ?? [];
  if (options.length === 0) return null;
  const noShow = order.status === "no_show";
  // MEH-4467: nobody «comes» to a delivery; the business comes to her.
  const delivery = noShow && order.fulfilment === "delivery";
  const said = order.buyer_answer;
  if (said && !changing) {
    return (
      <div className="space-y-2" data-testid="order-answer-said">
        {/* The buttons it replaces held the focus. */}
        <p ref={answered ? focusIt : null} tabIndex={-1} role="status" className="text-text">
          {t(noShow && options.includes(said) ? (delivery ? "said_no_show_delivery" : "said_no_show") : `said_${said}`)}
        </p>
        {/* One answer only, already given: nothing to change it to. */}
        {options.length > 1 && (
          <Button variant="outlined" size="sm" onClick={() => setChanging(true)} data-testid="order-answer-change">
            {t("change")}
          </Button>
        )}
      </div>
    );
  }
  const pickKey = (/** @type {string} */ answer) => {
    if (delivery) return answer === "came" ? "pick_came_delivery" : `pick_${answer}`;
    return noShow && answer === "received" ? "pick_received_no_show" : `pick_${answer}`;
  };
  const pick = async (/** @type {string} */ answer) => {
    if (!(await onAnswer(answer))) return;
    setAnswered(true);
    setChanging(false);
  };
  return (
    <div className="space-y-3" role="group" aria-labelledby="order-answer-ask" data-testid="order-answer">
      <p id="order-answer-ask" className="font-medium text-text">{t(delivery ? "ask_no_show_delivery" : ASK.get(order.status) ?? "ask_received")}</p>
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap">
        {options.map((answer) => (
          <Button key={answer} variant="outlined" busy={busy} onClick={() => pick(answer)} data-testid={`order-answer-${answer}`}>
            {t(pickKey(answer))}
          </Button>
        ))}
      </div>
      <p className="text-sm text-fg-muted">{t(delivery ? "private_no_show_delivery" : noShow ? "private_no_show" : "private")}</p>
    </div>
  );
}
