// @ts-check
/**
 * Module:   order-export
 * Purpose:  «הורדת קבצים» — read a month or a whole year of the owner's
 *           orders (products, group buys, surprise bags) and payments, and
 *           turn the orders into a CSV.
 * Touches:  GET /producers/me/product-orders/export.
 * Does NOT: render, sum anything, or hold a phone or an address (the server
 *           does not send them). The payments CSV is lib/order-month.js's.
 * Related:  components/dashboard/orders/OrderFiles.jsx,
 *           backend/app/services/product_order_export.py
 * History:  MEH-3962 follow-up (creation, 25/12/2026) · group buys and
 *           surprise bags in the same file (25/12/2026)
 */

import api from "@/lib/api";
import { GetOrdersExportProducersMeProductOrdersExportGetResponse } from "@/lib/generated/api.zod";
import { csvCell } from "@/lib/order-customers";
import { shiftMonth } from "@/lib/order-month";
import { shekelsPlain } from "@/lib/product-orders";

/** @typedef {{ name: string | null, variant_name: string | null, qty: number, price_unit?: string | null }} ExportItem */
/** @typedef {{ kind: "product" | "group_buy" | "rescue", order_day: string | null, ordered_on: string, customer_name: string | null, pickup_code: string | null, status: string, fulfilment: string | null, source: "site" | "owner", items: ExportItem[], total_agorot: number | null, paid_agorot: number | null }} ExportOrder */
/** @typedef {{ orders: ExportOrder[], payments: import("@/lib/order-month").MonthPayment[] }} OrdersExport */

/** @param {string} period YYYY-MM or YYYY @returns {Promise<OrdersExport>} */
export async function loadExport(period) {
  const { data } = await api.get("/producers/me/product-orders/export", { params: { period } });
  return /** @type {OrdersExport} */ (GetOrdersExportProducersMeProductOrdersExportGetResponse.parse(data));
}

/** Not known (a group's price before it closes, what a bag's buyer paid): an empty cell, never a zero. @param {number | null} agorot */
const amountCell = (agorot) => (agorot === null ? "" : shekelsPlain(agorot));

/**
 * One row per order, whatever became of it: the status column says so.
 * @param {ExportOrder[]} orders
 * @param {{ headers: string[], date: (iso: string) => string, kind: (order: ExportOrder) => string, customer: (order: ExportOrder) => string, status: (order: ExportOrder) => string, source: (key: "site" | "owner") => string, item: (item: ExportItem) => string }} format
 *        headers: [kind, due, sent, customer, status, source, items, total, paid]
 */
export function ordersCsv(orders, format) {
  const rows = orders.map((o) => [
    format.kind(o),
    o.order_day ? format.date(o.order_day) : "",
    format.date(o.ordered_on),
    format.customer(o),
    format.status(o),
    format.source(o.source),
    o.items.map(format.item).join("; "),
    amountCell(o.total_agorot),
    amountCell(o.paid_agorot),
  ]);
  // The BOM makes Excel read the Hebrew as UTF-8.
  return "\uFEFF" + [format.headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

const MONTHS_OFFERED = 12;
const YEAR_CHARS = 4; // "2026" out of "2026-12"

/**
 * What the file can cover: this year and the last (an accountant asks for the
 * last one in January), and the last twelve months. A shown month further back
 * joins with its year, so the choice always holds the month on screen.
 * @param {string} current today's month, YYYY-MM @param {string} shown
 * @returns {{ years: string[], months: string[] }} newest first
 */
export function filePeriods(current, shown) {
  const months = Array.from({ length: MONTHS_OFFERED }, (_, back) => shiftMonth(current, -back));
  if (!months.includes(shown)) months.push(shown);
  const year = Number(current.slice(0, YEAR_CHARS));
  return { years: [...new Set([String(year), String(year - 1), shown.slice(0, YEAR_CHARS)])], months };
}
