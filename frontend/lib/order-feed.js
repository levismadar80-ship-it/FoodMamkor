// @ts-check
/**
 * Module:   order-feed
 * Purpose:  The owner's private calendar link: read whether one is live, make
 *           a new one, turn it off.
 * Touches:  GET / POST / DELETE /producers/me/orders-calendar.
 * Does NOT: build the feed (backend/app/services/product_order_feed.py) or
 *           keep the link: it exists only in the answer that made it.
 * Related:  components/dashboard/orders/OrderCalendarFeedCard.jsx,
 *           lib/calendar-links.js (the two «add to calendar» addresses),
 *           components/ui/AddToCalendarButton.jsx (one slot as an .ics file —
 *           this is the subscribed feed of every order)
 * History:  MEH-3962 (creation, 09/12/2026)
 */

import api from "@/lib/api";
import {
  CreateFeedProducersMeOrdersCalendarPostResponse,
  GetFeedStateProducersMeOrdersCalendarGetResponse,
} from "@/lib/generated/api.zod";

const PATH = "/producers/me/orders-calendar";

/** @returns {Promise<{ active: boolean }>} */
export async function loadFeedState() {
  const { data } = await api.get(PATH);
  return GetFeedStateProducersMeOrdersCalendarGetResponse.parse(data);
}

/** @returns {Promise<string>} the new link; the old one stops working */
export async function createFeed() {
  const { data } = await api.post(PATH);
  return CreateFeedProducersMeOrdersCalendarPostResponse.parse(data).url;
}

export async function deleteFeed() {
  await api.delete(PATH);
}
