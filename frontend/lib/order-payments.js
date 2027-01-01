// @ts-check
/**
 * Module:   order-payments
 * Purpose:  MEH-3962 — the business's payment log on an order (a deposit,
 *           then the balance): how much is left, and the calls that add or
 *           delete a payment.
 * Touches:  POST / DELETE /producers/me/product-orders/{id}/payments.
 * Does NOT: decide «שולם»: the server sets paid_at when the sum covers the
 *           price (services/product_order_payments.py). Does NOT move money.
 * Related:  components/dashboard/orders/OrderPayments.jsx, lib/order-paid.js
 * History:  MEH-3962 (creation, 09/12/2026; idea from Cake it)
 */

import api from "@/lib/api";
import {
  AddOrderPaymentProducersMeProductOrdersOrderIdPaymentsPostResponse,
  DeleteOrderPaymentProducersMeProductOrdersOrderIdPaymentsPaymentIdDeleteResponse,
} from "@/lib/generated/api.zod";
import { toPayAgorot } from "@/lib/product-orders";
import SHARED from "@/lib/server-constants.json";

/** The same methods a business picks on its page («איך משלמים לעסק?»). */
export const PAYMENT_METHODS = SHARED.order_payment_methods;

/** What the logged payments came to. */
export const paidAgorot = (/** @type {any} */ order) => order?.paid_agorot ?? 0;

/** What is left to pay, never below zero. */
export const leftAgorot = (/** @type {any} */ order) => Math.max(0, toPayAgorot(order) - paidAgorot(order));

/**
 * @param {string} orderId
 * @param {{ amount_agorot: number, method: string, paid_on?: string, idempotency_key: string }} payment
 */
export async function addOrderPayment(orderId, payment) {
  const { data } = await api.post(`/producers/me/product-orders/${orderId}/payments`, payment);
  return AddOrderPaymentProducersMeProductOrdersOrderIdPaymentsPostResponse.parse(data);
}

/** @param {string} orderId @param {string} paymentId */
export async function deleteOrderPayment(orderId, paymentId) {
  const { data } = await api.delete(`/producers/me/product-orders/${orderId}/payments/${paymentId}`);
  return DeleteOrderPaymentProducersMeProductOrdersOrderIdPaymentsPaymentIdDeleteResponse.parse(data);
}
