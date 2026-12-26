// @ts-check
"use client";
/**
 * Module:   restock-requests
 * Purpose:  «לעדכן אותי» on a business page (MEH-4000 follow-up, Sapir 29/11):
 *           which sold-out products the signed-in buyer waits for, shared by
 *           every row and the product sheet of the page, read once.
 * Touches:  GET /producers/{id}/restock-requests/mine (once per business, only
 *           for a signed-in buyer, only when a row needs it), PUT and DELETE
 *           /products/{id}/restock-request.
 * Does NOT: decide whether a product is sold out — the order menu's
 *           `in_stock` does (lib/order-cart.js). Does NOT send anything: the
 *           server emails when the owner puts the product back.
 * Related:  components/public/RestockControl.jsx, components/public/PendingAlerts.jsx,
 *           backend/app/routers/product_restock.py
 * History:  MEH-4000 follow-up (creation, 29/11/2026)
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";

import api from "@/lib/api";
import { MyRestockRequestsSchema } from "@/lib/api-responses";

/** @type {Map<string, Set<string>>} producer id → product ids waited for */
const waiting = new Map();
/** @type {Map<string, Promise<void>>} one read per business */
const reads = new Map();
/** @type {Set<() => void>} */
const listeners = new Set();
const EMPTY = new Set();

function emit() {
  for (const l of listeners) l();
}

/** @param {() => void} l */
function subscribeRestock(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** @param {string} producerId */
function readOnce(producerId) {
  if (!reads.has(producerId)) {
    const p = api
      .get(`/producers/${producerId}/restock-requests/mine`)
      .then(({ data }) => {
        // Rule 19: a payload that is not the contract reads as "waits for none".
        const parsed = MyRestockRequestsSchema.safeParse(data);
        const ids = parsed.success ? parsed.data.product_ids : [];
        waiting.set(producerId, new Set(ids.map(String)));
        emit();
      })
      .catch(() => {
        // Unknown = not waiting; the button still works, and a PUT is idempotent.
        reads.delete(producerId);
      });
    reads.set(producerId, p);
  }
  return reads.get(producerId);
}

/** @param {string} producerId @param {string} id @param {boolean} on */
function markWaiting(producerId, id, on) {
  const next = new Set(waiting.get(producerId) ?? []);
  if (on) next.add(id);
  else next.delete(id);
  waiting.set(producerId, next);
  emit();
}

/**
 * The ask a guest made before signing in (PendingAlerts). The page's own read
 * may still be on its way, and landing later it would undo the mark.
 * @param {string} producerId @param {string} productId
 */
export async function askRestock(producerId, productId) {
  await api.put(`/products/${productId}/restock-request`);
  await reads.get(producerId);
  markWaiting(producerId, productId, true);
}

/** Test seam: forget every read (each test starts with a fresh page). */
export function resetRestockRequests() {
  waiting.clear();
  reads.clear();
  emit();
}

/**
 * @param {string | undefined} producerId
 * @param {string} productId
 * @param {boolean} signedIn
 * @returns {{ waits: boolean, ask: () => Promise<void>, cancel: () => Promise<void> }}
 */
export function useRestockRequest(producerId, productId, signedIn) {
  useEffect(() => {
    if (signedIn && producerId) readOnce(producerId);
  }, [signedIn, producerId]);
  const set = useSyncExternalStore(
    subscribeRestock,
    () => (producerId && waiting.get(producerId)) || EMPTY,
    () => EMPTY,
  );
  const id = String(productId);
  /** @param {boolean} on */
  const mark = useCallback((on) => {
    if (producerId) markWaiting(producerId, id, on);
  }, [producerId, id]);
  const ask = useCallback(async () => {
    await api.put(`/products/${id}/restock-request`);
    mark(true);
  }, [id, mark]);
  const cancel = useCallback(async () => {
    await api.delete(`/products/${id}/restock-request`);
    mark(false);
  }, [id, mark]);
  return { waits: set.has(id), ask, cancel };
}
