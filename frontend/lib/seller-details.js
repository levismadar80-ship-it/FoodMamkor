// @ts-check
/**
 * Module:   seller-details
 * Purpose:  Read the seller's name, business number and town for something
 *           sold on the site: a product order, a group buy, a rescue bag, a
 *           paid event or workshop.
 * Touches:  GET /producers/{id}/seller · /group-buys/{id}/seller · /rescue/offers/{id}/seller ·
 *           /events/{id}/seller · /experiences/{id}/seller.
 * Does NOT: run before the shopper opens «פרטי המוכר»: the number is a
 *           person's ID at times, so no page carries it on its own.
 * Related:  components/public/SellerDetails.jsx, backend/app/services/seller_details.py
 * History:  MEH-4467 (creation)
 */

import api from "@/lib/api";
// The five routes answer one shape (backend/app/schemas/seller_details.py).
import { EventSellerEventsEventIdSellerGetResponse as SellerSchema } from "@/lib/generated/api.zod";

/** @param {Promise<{ data: unknown }>} request */
async function parsedSeller(request) {
  const { data } = await request;
  return SellerSchema.parse(data);
}

/** @param {string} id a business that takes orders */
export const loadOrderSeller = (id) => parsedSeller(api.get(`/producers/${id}/seller`));
/** @param {string} id */
export const loadGroupBuySeller = (id) => parsedSeller(api.get(`/group-buys/${id}/seller`));
/** @param {string} id */
export const loadBagSeller = (id) => parsedSeller(api.get(`/rescue/offers/${id}/seller`));
/** @param {string} kind «events» or «experiences» @param {string} id */
export const loadSignupSeller = (kind, id) =>
  parsedSeller(kind === "events" ? api.get(`/events/${id}/seller`) : api.get(`/experiences/${id}/seller`));
