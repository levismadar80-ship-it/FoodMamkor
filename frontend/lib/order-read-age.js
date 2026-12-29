// @ts-check
/**
 * Module:   lib/order-read-age
 * Purpose:  MEH-4467 — how long ago the server last answered for the buyer's
 *           open order. The page reads it every 30 seconds
 *           (lib/use-order-live.js); when that fails it stays on screen as it
 *           was, and a sum copied from it into a message may be out of date.
 * Does NOT: hold the order, or tell two orders apart: one order page is open
 *           at a time, and it reads its order before it shows it.
 * Related:  lib/buyer-order.js `readStatus` (marks), OrderSharePickup.jsx (asks).
 */

// Two of the page's own reads.
const FRESH_MS = 60_000;

let readAt = -Infinity;

export function markOrderRead() {
  readAt = Date.now();
}

export const orderReadRecently = () => Date.now() - readAt <= FRESH_MS;
