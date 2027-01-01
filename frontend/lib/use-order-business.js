// @ts-check
"use client";
/**
 * Module:   use-order-business
 * Purpose:  The one read of the business behind an order or a cart: the order
 *           page, /cart and the home page's open cart row. One key, so one
 *           request.
 * Touches:  GET /producers/{id} (public).
 * Does NOT: draw anything (order/[id]/OrderBusinessLinks.jsx does). It is a
 *           file of its own so the home page does not load that page's buttons.
 * History:  MEH-4111 (creation, inside OrderBusinessLinks.jsx); Refs MEH-4069
 *           (moved here, 30/12/2026)
 */

import { OrderBusinessSchema } from "@/lib/api-responses-business";
import { useApi } from "@/lib/use-api";

// Rule 19: a body that does not parse is no business — the block hides.
const parseBusiness = (/** @type {unknown} */ data) => {
  const parsed = OrderBusinessSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
};

/**
 * MEH-4111: OrderStatusClient calls it too, and holds its loader until the
 * read has answered (data or error): the business block arrived ~150px tall
 * after the order had painted and pushed everything under it (CLS 0.129 on
 * /order/<id>).
 * @param {string | null | undefined} producerId
 */
export function useOrderBusiness(producerId) {
  return useApi(producerId ? `/producers/${producerId}` : null, {
    transform: parseBusiness,
    view: "order-business",
  });
}
