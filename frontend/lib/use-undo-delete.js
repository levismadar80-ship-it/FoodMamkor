// @ts-check
"use client";

/**
 * Module:   useUndoDelete
 * Purpose:  «ביטול» after a delete. The row leaves the screen at once, the
 *           toast offers «ביטול», and the request is sent only when the toast
 *           is gone. So «ביטול» puts back the very same row, with its photo,
 *           its place and everything that hangs on it; the server deletes for
 *           good and has nothing to restore from.
 * Does NOT: ask before deleting (the caller's dialog). Hold two deletes at
 *           once: a second delete sends the first.
 * Sends early when: the screen closes, the tab is hidden or closed (a delete
 *           that was confirmed must not be lost), or the caller awaits flush()
 *           before a write that must not meet the row on the server.
 *           For a removal the server can take back, use lib/offer-undo.js: it
 *           removes at once and «ביטול» sends it back.
 * Related:  components/ProductsSection.jsx, lib/toast.js (action.onClick),
 *           __tests__/ProductDeleteUndo.test.jsx.
 *
 * @example
 * const undo = useUndoDelete();
 * undo.start({ send, restore, failed, message: t("deleted"), label: t("undo") });
 */

import { useCallback, useEffect, useMemo, useRef } from "react";
import { dismissToast, showToast } from "@/lib/toast";

export const UNDO_MS = 8000;
const TOAST_ID = "undo-delete";
/** @param {string} key */
const failedToastId = (key) => `undo-delete-failed:${key}`;
const ACTION = '[data-testid="toast-action"]';

// The delete on its way to the server. Outside the hook, so a screen that
// closes and opens again waits for it before it reads the list.
let sending = /** @type {Promise<void> | null} */ (null);

/** The delete still on its way to the server, for a list about to be read; null when there is none. */
export const deleteOnItsWay = () => sending;

/**
 * @typedef {{ key?: string, send: () => Promise<unknown>, restore: () => void, failed: (toast: { id?: string }) => void,
 *   message: string, label: string, focusBack?: () => void, keepFocus?: boolean }} PendingDelete
 *   key: which row this is; its earlier «not deleted» closes when it is deleted again
 *   send: the request; restore: put the row back; failed: say it was not deleted, in a toast with these options;
 *   focusBack: where the focus goes when the toast closes under it;
 *   keepFocus: leave the focus where the screen put it (the approvals screen
 *     moves it to the next item, and has Ctrl+Z for «ביטול»)
 */

export function useUndoDelete() {
  const pending = useRef(/** @type {(PendingDelete & { timer: ReturnType<typeof setTimeout> }) | null} */ (null));

  const take = useCallback(() => {
    const job = pending.current;
    if (!job) return null;
    pending.current = null;
    clearTimeout(job.timer);
    const held = document.activeElement?.matches(ACTION);
    dismissToast(TOAST_ID);
    if (held) job.focusBack?.();
    return job;
  }, []);

  /** Send a waiting delete now. Null when nothing is waiting or on its way. */
  const flush = useCallback(() => {
    const job = take();
    if (!job) return sending;
    const mine = job.send().then(
      () => {},
      () => {
        job.restore();
        job.failed(job.key ? { id: failedToastId(job.key) } : {});
      },
    );
    // Two on their way: whoever waits, waits for both.
    const all = Promise.all([sending, mine]).then(() => {}).finally(() => {
      if (sending === all) sending = null;
    });
    sending = all;
    return all;
  }, [take]);

  const start = useCallback((/** @type {PendingDelete} */ job) => {
    flush();
    if (job.key) dismissToast(failedToastId(job.key));
    pending.current = { ...job, timer: setTimeout(flush, UNDO_MS) };
    showToast.success(job.message, {
      id: TOAST_ID,
      duration: UNDO_MS,
      action: { label: job.label, onClick: () => take()?.restore() },
    });
    // The toast is last in the page, far from the row: without this a keyboard
    // could not reach it in time. A mouse shows no ring (focus-visible).
    if (job.keepFocus) return;
    setTimeout(() => /** @type {HTMLElement | null} */ (document.querySelector(ACTION))?.focus({ preventScroll: true }), 0);
  }, [flush, take]);

  /** «ביטול» from the keyboard: same as pressing it on the toast. */
  const undo = useCallback(() => take()?.restore(), [take]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  return useMemo(() => ({ start, flush, undo }), [start, flush, undo]);
}
