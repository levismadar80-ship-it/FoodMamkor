// @ts-check
"use client";

/**
 * Module:   use-order-seen
 * Purpose:  Tell the server that a pending order's card or closed row was on the business's
 *           screen, so the buyer's page can say «בית העסק ראה את הבקשה».
 * Touches:  POST /producers/me/product-orders/seen (markSeen).
 * Does NOT: decide who counts as the business (the route answers 403 to an
 *           admin) or stamp twice (the server keeps the first time).
 * Related:  components/dashboard/orders/OrderCard.jsx, OrdersWaiting.jsx,
 *           backend/app/routers/product_order_business.py (mark_seen)
 * History:  MEH-4858 (creation)
 */

import { useEffect } from "react";
import { markSeen } from "@/lib/product-orders";

/** Half the card on screen counts as seen. */
const SEEN_SHARE = 0.5;
/** Cards that come on screen together go in one request. */
const BATCH_MS = 800;

/** Ids sent (or queued) in this tab, so a re-render or a re-mount sends none. */
const sent = new Set();
/** @type {Set<string>} */
let queue = new Set();
/** @type {ReturnType<typeof setTimeout> | null} */
let timer = null;

function sendQueue() {
  timer = null;
  const ids = [...queue];
  queue = new Set();
  // Best effort: a miss only hides a hint. The ids are forgotten, so the next
  // time the card is drawn (the board refreshes, a tab is opened again) it retries.
  if (ids.length) markSeen(ids).catch(() => ids.forEach((id) => sent.delete(id)));
}

/** @param {string} id */
function report(id) {
  if (sent.has(id)) return;
  sent.add(id);
  queue.add(id);
  if (!timer) timer = setTimeout(sendQueue, BATCH_MS);
}

/**
 * @param {{ current: Element | null }} ref the card's element
 * @param {{ id: string, status: string }} order
 * @param {boolean} [real]  false for a practice order: there is no row to mark (MEH-4882)
 */
export default function useOrderSeen(ref, order, real = true) {
  const watch = real && order.status === "pending" && !sent.has(order.id);
  useEffect(() => {
    const el = ref.current;
    if (!watch || !el || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        report(order.id);
        observer.disconnect();
      }
    }, { threshold: SEEN_SHARE });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, watch, order.id]);
}

/** Test seam: forget what this tab sent. */
export function resetOrderSeenForTest() {
  sent.clear();
  queue = new Set();
  if (timer) clearTimeout(timer);
  timer = null;
}
