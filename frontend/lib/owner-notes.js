// @ts-check
/**
 * Module:   owner-notes
 * Purpose:  Save a business's private notes (MEH-4038): the note on one order
 *           and the note on one customer. The buyer never sees either.
 * Touches:  PUT /producers/me/product-orders/{id}/owner-note ·
 *           PUT /producers/me/product-orders/customers/note.
 * Does NOT: render (components/dashboard/orders/OwnerNoteField.jsx does) or
 *           hold copy (`dashboard.producer.orders.owner_note.*`).
 * Related:  backend/app/routers/product_order_notes.py
 * History:  MEH-4038 (creation, 30/11/2026)
 */

import api from "@/lib/api";
import { withSeen } from "@/lib/use-seen";
import {
  PutCustomerNoteProducersMeProductOrdersCustomersNotePutResponse,
  PutOrderOwnerNoteProducersMeProductOrdersOrderIdOwnerNotePutResponse,
} from "@/lib/generated/api.zod";

/** Blank is no note. */
function cleaned(/** @type {string} */ note) {
  return note.trim() || null;
}

/**
 * The note on one order. Resolves to the updated order (the business view).
 * @param {string} orderId
 * @param {string} note
 * @param {string | null} opened the note the box was opened with (use-seen.js)
 */
export async function saveOrderNote(orderId, note, opened) {
  const { data } = await api.put(`/producers/me/product-orders/${orderId}/owner-note`, withSeen({ note: cleaned(note) }, { note: opened }));
  return PutOrderOwnerNoteProducersMeProductOrdersOrderIdOwnerNotePutResponse.parse(data);
}

/**
 * The note on one customer, named by the phone the customer list sent.
 * Resolves to `{ phone, note }`.
 * @param {string} phone
 * @param {string} note
 * @param {string | null} opened the note the box was opened with (use-seen.js)
 */
export async function saveCustomerNote(phone, note, opened) {
  const { data } = await api.put("/producers/me/product-orders/customers/note", withSeen({ phone, note: cleaned(note) }, { note: opened }));
  return PutCustomerNoteProducersMeProductOrdersCustomersNotePutResponse.parse(data);
}
