// @ts-check
"use client";

/**
 * Module:   PracticeOrderClient
 * Purpose:  The practice order in the real order card and the real customer
 *           page. Each of her buttons sends the order again with one more step.
 * Does NOT: keep anything: with no order in memory (a reload) it opens the
 *           form again.
 * Related:  lib/practice-order.js, components/dashboard/practice/PracticeFrame.jsx,
 *           components/dashboard/orders/OrderCard.jsx, order/[id]/OrderStatusClient.jsx
 * History:  MEH-4882 (creation).
 */

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import PracticeFrame from "@/components/dashboard/practice/PracticeFrame";
import { useRouter } from "@/i18n/navigation";
import { PracticeActProvider, peekPractice, runPractice } from "@/lib/practice-order";

const FORM_PATH = "/producer/dashboard/orders/preview";
const ORDERS_PATH = "/producer/dashboard/orders";
const CONFLICT = 409;
const nothing = () => {};
const noRef = () => ({});

export default function PracticeOrderClient() {
  const t = useTranslations("dashboard.producer.practice");
  const tOrders = useTranslations("dashboard.producer.orders");
  const router = useRouter();
  const [practice, setPractice] = useState(peekPractice);
  // The slot passed, or a product was closed, while this screen stood open:
  // the card shows the server's words, and the way to start again appears.
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    if (!practice) router.replace(FORM_PATH);
  }, [practice, router]);

  const act = useMemo(() => {
    if (!practice) return null;
    return async (/** @type {string} */ _id, /** @type {string} */ action, /** @type {Record<string, any>} */ body = {}) => {
      try {
        const next = await runPractice(practice.order, [...practice.steps, { action, ...body }]);
        setPractice(next);
        return next.business;
      } catch (error) {
        // A wrong pickup code is a 409 too, and she can simply type it again.
        const typedCode = action === "handed" && Boolean(body.pickup_code);
        if (!typedCode && /** @type {any} */ (error)?.response?.status === CONFLICT) setStuck(true);
        throw error;
      }
    };
  }, [practice]);

  if (!practice || !act) return null;
  const { status } = practice.business;
  return (
    <PracticeFrame
      ended={stuck || status === "handed" || status === "declined"}
      ending={status === "handed" ? t("done") : null}
      againHref={FORM_PATH}
      backHref={ORDERS_PATH}
      backLabel={tOrders("title")}
      backText={tOrders("day.back")}
      business={
        <PracticeActProvider value={act}>
          <ul>
            <OrderCard order={practice.business} onChanged={nothing} />
          </ul>
        </PracticeActProvider>
      }
      buyer={<OrderStatusView order={practice.buyer} onChange={nothing} refOf={noRef} practice />}
    />
  );
}
