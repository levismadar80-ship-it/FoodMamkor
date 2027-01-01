// @ts-check
"use client";

/**
 * Module:   offer-undo
 * Purpose:  «ביטול» after something was taken off AT ONCE: the change is
 *           already saved, the message says so, and «ביטול» puts it back.
 *           A button that failed to put it back says so and can be tried again.
 * Does NOT: move the focus out of an open window, whose Tab stays inside it:
 *           there, «ביטול» is a line in the window itself
 *           (map/components/VisitRoute.jsx). Nor hold the request back: a
 *           delete the server cannot reverse waits for the message to close
 *           instead (lib/use-undo-delete.js).
 * Why no hook: the control often leaves with what it removed (a heart on
 *           /favorites), and its «ביטול» has to outlive it.
 * Related:  lib/toast.js, lib/use-heart-save.jsx, docs/DESIGN.md «Ask before
 *           what cannot be taken back» · scripts/checks/undo-and-way-guard.sh
 * History:  MEH-3135 (creation).
 */
import { showToast } from "@/lib/toast";
import { UNDO_MS } from "@/lib/use-undo-delete";

const ACTION = '[data-testid="toast-action"]';

/** Focus has nowhere to be: its button left the page. */
const focusIsLost = () => !document.activeElement || document.activeElement === document.body;

/** Where focus goes when what held it is gone. */
export function focusMain() {
  const main = document.querySelector("main");
  if (!main) return;
  if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
  main.focus({ preventScroll: true });
}

/**
 * @param {{ id?: string, message: string, label: string, failed: string, retry: string,
 *   undo: () => unknown, focusBack?: () => void }} offer
 *   undo: puts it back; `false` or a throw means it did not work.
 *   id: one message per id, so a second removal replaces the first.
 *   focusBack: where focus goes after «ביטול», when the page has no better place.
 */
export function offerUndo({ id = "undo", message, label, failed, retry, undo, focusBack = focusMain }) {
  const putBack = async () => {
    let ok = false;
    try {
      ok = (await undo()) !== false;
    } catch {
      ok = false;
    }
    if (!ok) showToast.error(failed, { id, action: { label: retry, onClick: putBack } });
    // The pressed button left with the message.
    else setTimeout(() => focusIsLost() && focusBack(), 0);
  };
  showToast.success(message, { id, duration: UNDO_MS, action: { label, onClick: putBack } });
  // The message is last in the page: a keyboard whose button just left could
  // not reach it in time. A control that is still there keeps its focus.
  setTimeout(() => {
    if (focusIsLost()) /** @type {HTMLElement | null} */ (document.querySelector(ACTION))?.focus({ preventScroll: true });
  }, 0);
}
