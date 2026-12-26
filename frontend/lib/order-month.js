// @ts-check
/**
 * Module:   order-month
 * Purpose:  «סיכום החודש» — read one month of the owner's orders and turn its
 *           payments into the CSV she sends her accountant.
 * Touches:  GET /producers/me/product-orders/month.
 * Does NOT: sum anything (the server does:
 *           backend/app/services/product_order_month_report.py), issue a
 *           receipt, or render.
 * Related:  components/dashboard/orders/OrderMonthCard.jsx,
 *           lib/order-customers.js (csvCell, downloadCsv: the same file rules)
 * History:  MEH-3962 (creation, 09/12/2026)
 */

import api from "@/lib/api";
import { GetOrdersMonthProducersMeProductOrdersMonthGetResponse } from "@/lib/generated/api.zod";
import { csvCell } from "@/lib/order-customers";
import { shekelsPlain } from "@/lib/product-orders";

const MONTHS_IN_YEAR = 12;

/** @typedef {{ paid_on: string, customer_name: string, order_day: string, method: string, amount_agorot: number }} MonthPayment */
/** @typedef {{ name: string, variant_name: string | null, qty: number, total_agorot: number }} TopProduct */
/** @typedef {{ month: string, orders: number, total_agorot: number, received_agorot: number, cost_agorot: number | null, left_agorot: number | null, without_cost: number, payments: MonthPayment[], top_products: TopProduct[], channels?: Record<string, number>, accepted_orders?: number | null, cancelled_by_business?: number | null, has_reservations?: boolean }} OrdersMonth */

/** @param {string} month YYYY-MM @returns {Promise<OrdersMonth>} */
export async function loadMonth(month) {
  const { data } = await api.get("/producers/me/product-orders/month", { params: { month } });
  return /** @type {OrdersMonth} */ (GetOrdersMonthProducersMeProductOrdersMonthGetResponse.parse(
    // MEH-4572: a backend a deploy behind has no top_products yet; the card
    // must not turn into an error for that window.
    { top_products: [], channels: {}, ...data },
  ));
}

/** "2026-12" moved by n months: shiftMonth("2026-12", 1) → "2027-01". */
export function shiftMonth(/** @type {string} */ month, /** @type {number} */ n) {
  const [year, number] = month.split("-").map(Number);
  const index = year * MONTHS_IN_YEAR + (number - 1) + n;
  const y = Math.floor(index / MONTHS_IN_YEAR);
  const m = (index % MONTHS_IN_YEAR) + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

/**
 * One row per payment, for the accountant.
 * @param {MonthPayment[]} payments
 * @param {{ headers: string[], date: (iso: string) => string, method: (key: string) => string }} format
 *        headers: [paid on, customer, order day, method, amount]
 */
export function paymentsCsv(payments, format) {
  const rows = payments.map((p) => [
    format.date(p.paid_on),
    p.customer_name,
    format.date(p.order_day),
    format.method(p.method),
    shekelsPlain(p.amount_agorot),
  ]);
  // The BOM makes Excel read the Hebrew as UTF-8.
  return "﻿" + [format.headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
