// @ts-check
/**
 * Module:   order-updates
 * Purpose:  Who tells a customer that an approved order changed: the site, or
 *           the business itself. One answer for the edit, the late hour and
 *           «נגמר», so no screen promises a message that is not sent.
 * Does NOT: send, or decide what is sent (the server does:
 *           backend/app/services/product_order_update_message.py).
 * Related:  lib/server-constants.json (`order_updates_live`, from
 *           ORDER_UPDATES_LIVE)
 * History:  MEH-4467 (creation; off until Sapir says)
 */

import SHARED from "@/lib/server-constants.json";

/** The WhatsApp about a changed order is sent. While it is off, the business writes. */
export const updatesLive = () => Boolean(SHARED.order_updates_live);

/** The site messages only a customer who ordered on it. @param {{ source?: string | null }} order */
export const siteTells = (order) => updatesLive() && order.source !== "owner";
