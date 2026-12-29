// @ts-check
/**
 * Module:   bloom-on-show
 * Purpose:  A ref for the confirmation that appears after something succeeded:
 *           the logo's flower opens over it once, when it comes up.
 * Does NOT: decide that it succeeded just now. The caller passes the ref only
 *           then, never on a later visit to the same confirmation.
 * Related:  lib/save-bloom.js, app/[locale]/order/[id]/OrderStatusClient.jsx
 *           (the order just sent, the first success moment)
 */
import { playSaveBloom } from "@/lib/save-bloom";

/** One function for good, so React calls it when the box mounts and not on every render. @param {HTMLElement | null} el */
export function bloomOnShow(el) {
  if (!el) return;
  // A frame later the box is in its place: focus may have scrolled to it.
  requestAnimationFrame(() => el.isConnected && playSaveBloom(el, { variant: "flower" }));
}
