// @ts-check
/**
 * Module:   order-paid
 * Purpose:  MEH-3962 — the business's «שולם» mark on an on-site order: which
 *           orders can carry it, which are still owed for, and the call that
 *           sets or clears it.
 * Touches:  POST /producers/me/product-orders/{id}/paid.
 * Does NOT: move money — the buyer pays the business directly (ADR-042 §5).
 *           The statuses come from backend/app/services/product_order_paid.py
 *           (PAYABLE_STATUSES, UNPAID_LIST_STATUSES); the server decides.
 * Related:  components/dashboard/orders/OrderPaidControl.jsx, OrdersBoard.jsx
 * History:  MEH-3962 (creation, 27/11/2026; idea from KAMA); MEH-4518 (the
 *           owed orders come with the board's one read, GET /board)
 */

import api from "@/lib/api";
import { MarkOrderPaidProducersMeProductOrdersOrderIdPaidPostResponse } from "@/lib/generated/api.zod";
import SHARED from "@/lib/server-constants.json";

const PAYABLE = new Set(SHARED.order_payable_statuses);

/** The business took the order on, so «סמנו כשולם» makes sense. */
export const canMarkPaid = (/** @type {any} */ order) => PAYABLE.has(order?.status);

/** Still owed for. The server decides (`owed`, product_order_paid.is_owed):
 * a handed order counts only from the day the mark existed. */
export const isOwed = (/** @type {any} */ order) => order?.owed === true;

/** @param {any[]} orders */
export const owedOrders = (orders) => orders.filter((order) => isOwed(order));

/**
 * @param {string} orderId
 * @param {boolean} paid
 */
export async function setOrderPaid(orderId, paid) {
  const { data } = await api.post(`/producers/me/product-orders/${orderId}/paid`, { paid });
  return MarkOrderPaidProducersMeProductOrdersOrderIdPaidPostResponse.parse(data);
}
