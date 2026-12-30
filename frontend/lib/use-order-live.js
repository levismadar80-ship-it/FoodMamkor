// @ts-check
"use client";

/**
 * Module:   lib/use-order-live
 * Purpose:  Keep the buyer's open order page current: while the order is open
 *           and the tab is visible, read its status every 30 seconds, and
 *           once when the tab comes back into view, so «אושרה» arrives
 *           without a refresh.
 * Does NOT: show a failure (the page stays as it is until the next check),
 *           change the page under an open dialog, or put an answer that
 *           started before the buyer's own cancel or accept over it.
 * Related:  lib/use-orders-live.js (the owner's board, the same shape),
 *           app/[locale]/order/[id]/OrderStatusClient.jsx
 * History:  Sapir 23/12/2026, thread «Improve site design by Emil's skill».
 */

import { useEffect, useRef } from "react";
import { isOpenOrder, readStatus } from "@/lib/buyer-order";
import { dialogOpen } from "@/lib/dialog-open";
import { markOrderRead } from "@/lib/order-read-age";

const CHECK_EVERY_MS = 30_000;
const TOO_MANY = 429;
const SERVER_ERROR = 500;

// After failures in a row the next checks are skipped: 1, 3, 7, then 9 (5 minutes).
const MOST_SKIPPED = 9;

/** The link stopped working (expired, signed out), or the answer is not an
 * order this page can read: asking again changes nothing. */
const isFinal = (/** @type {any} */ err) => {
  if (Array.isArray(err?.issues)) return true; // zod
  const code = err?.response?.status;
  return Boolean(code) && code < SERVER_ERROR && code !== TOO_MANY;
};

/**
 * @param {any} order the order on the screen; null until the first read
 * @param {() => object | null} refOf what names the order to the server
 * @param {(order: any) => void} onFresh gets the order when it changed
 */
export default function useOrderLive(order, refOf, onFresh) {
  const latest = useRef({ order, refOf, onFresh });
  // Bumped on every order the page shows: an answer that started before the
  // buyer's own action is older than the screen.
  const epoch = useRef(0);
  // Refs are written after the render commits, never during it (react-hooks/refs).
  useEffect(() => {
    latest.current = { order, refOf, onFresh };
  });
  useEffect(() => {
    epoch.current += 1;
  }, [order]);

  const open = Boolean(order) && isOpenOrder(order.status);
  const id = order?.id;
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    let busy = false;
    let failures = 0;
    let skip = 0;
    const check = async () => {
      const ref = latest.current.refOf();
      if (!live || busy || !ref || document.visibilityState !== "visible" || dialogOpen()) return;
      busy = true;
      const started = epoch.current;
      const asked = Date.now();
      try {
        const read = await readStatus(ref);
        failures = 0;
        if (!live || epoch.current !== started || dialogOpen()) return;
        const shown = latest.current.order;
        if (JSON.stringify(read) === JSON.stringify(shown)) markOrderRead(shown, asked);
        else latest.current.onFresh(markOrderRead(read, asked));
      } catch (err) {
        if (isFinal(err)) live = false;
        failures += 1;
        skip = Math.min(2 ** failures - 1, MOST_SKIPPED);
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => {
      if (skip > 0) skip -= 1;
      else void check();
    }, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [open, id]);
}
