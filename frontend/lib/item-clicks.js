// @ts-check

/**
 * Module:   item-clicks
 * Purpose:  MEH-4623 — tell the server a visitor opened a product's sheet or a
 *           gallery photo on a business page, for the owner's «מה מעניין
 *           אצלכם». One open per item per page load: paging back to the same
 *           photo or product is not a second open.
 * Does NOT: decide who counts (the server skips bots, the owner and admins)
 *           or send anything about the visitor beyond the session token the
 *           other beacons send.
 * Related:  backend POST /producers/{id}/item-click ·
 *           app/[locale]/producer/[id]/components/ProducerSections.jsx ·
 *           components/ImageGallery.jsx.
 * History:  MEH-4623 (creation).
 */

import { isCountedVisit } from "@/lib/counted-visit"; // MEH-4467

/** @type {Set<string>} */
const sent = new Set();

/**
 * @param {string | null | undefined} producerId
 * @param {{ kind: "product" | "photo", item: string | null | undefined }} opened
 *   `item` is the product id, or the photo URL
 */
export function trackItemClick(producerId, { kind, item }) {
  if (!producerId || typeof item !== "string" || !item.trim()) return;
  if (!isCountedVisit()) return;
  const key = `${producerId}|${kind}|${item}`;
  if (sent.has(key)) return;
  sent.add(key);
  // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
  const token = typeof localStorage === "undefined" ? null : localStorage.getItem("token");
  /** @type {Record<string, string>} */
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  try {
    fetch(`/api/producers/${producerId}/item-click`, {
      method: "POST",
      headers,
      body: JSON.stringify({ kind, item }),
      keepalive: true,
    }).catch(() => { /* a lost click count is not worth a message or a retry; keepalive already tries past unload */ });
  } catch {
    // tracking is best-effort
  }
}

/** Test seam: forget what was sent. */
export function resetItemClicks() {
  sent.clear();
}
