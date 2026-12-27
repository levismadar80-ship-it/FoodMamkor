// @ts-check
/**
 * Module:   punch-card
 * Purpose:  «כרטיסייה ללקוחות»: the owner's read and save, the mark that a
 *           gift was handed over, and the buyer's cards out of her orders.
 * Touches:  GET / PUT /producers/me/punch-card,
 *           POST /producers/me/product-orders/{id}/punch-gift.
 * Does NOT: count stamps or hold a rule of the card: the server does
 *           (backend/app/services/product_order_punch.py).
 * Related:  components/public/PunchCard.jsx (how a card looks) ·
 *           components/dashboard/orders/OrderPunchGift.jsx ·
 *           app/[locale]/producer/dashboard/punch-card/page.js
 */

import api from "@/lib/api";
import {
  GetMyPunchCardProducersMePunchCardGetResponse,
  MarkPunchGiftProducersMeProductOrdersOrderIdPunchGiftPostResponse,
  PutMyPunchCardProducersMePunchCardPutResponse,
} from "@/lib/generated/api.zod";

/** @typedef {{ active: boolean, needed: number | null, reward: string | null }} PunchCardForm */

export async function readPunchCard() {
  const { data } = await api.get("/producers/me/punch-card");
  return GetMyPunchCardProducersMePunchCardGetResponse.parse(data);
}

/** @param {PunchCardForm} form */
export async function savePunchCard(form) {
  const { data } = await api.put("/producers/me/punch-card", form);
  return PutMyPunchCardProducersMePunchCardPutResponse.parse(data);
}

/**
 * The gift for the card `orderId` filled was handed over, or the mark is
 * taken back.
 * @param {string} orderId
 * @param {boolean} given
 */
export async function markPunchGift(orderId, given) {
  const { data } = await api.post(`/producers/me/product-orders/${orderId}/punch-gift`, { given });
  return MarkPunchGiftProducersMeProductOrdersOrderIdPunchGiftPostResponse.parse(data);
}

/**
 * The buyer's cards, one for each business, a full one first. Every order of
 * a business carries the same card, so the first order that has one is enough.
 * @param {any[]} orders her orders, newest first
 */
export function punchCardsOf(orders) {
  const seen = new Map();
  for (const order of orders) {
    if (order.punch_card && !seen.has(order.producer_id)) {
      seen.set(order.producer_id, { id: order.producer_id, name: order.producer_name, card: order.punch_card });
    }
  }
  return [...seen.values()].sort((a, b) => Number(b.card.full) - Number(a.card.full));
}
