// @ts-check
/**
 * Module:   viewer
 * Purpose:  Who is looking, for the counting code only: an owner on her own
 *           page and an admin are not visitors. The server already leaves them
 *           out of a business's numbers; the PostHog events mark them
 *           `internal: true`, so the view-to-contact rate can leave them out
 *           too (MEH-4467).
 * Touches:  memory only. Nothing is stored and no id is sent anywhere.
 * Set by:   lib/auth-context.js, once the session is known and on each change.
 * Does NOT: decide what anyone may see or do (auth.py, lib/own-business.js).
 */
import { ownsBusiness } from "@/lib/own-business";

/** @typedef {{ role?: string, producer_id?: string | null } | null} Viewer */

/** @type {Viewer | undefined} undefined: the session is not known yet */
let viewer;
/** @type {Array<() => void>} */
let waiting = [];

/** @param {Viewer | undefined} next  undefined: not known (again) */
export function setViewer(next) {
  viewer = next;
  if (next === undefined) return;
  const run = waiting;
  waiting = [];
  for (const fn of run) fn();
}

/**
 * Now, or once the session is known: a page view is counted as the page
 * loads, before /auth/me has answered.
 * @param {() => void} fn
 */
export function whenViewerKnown(fn) {
  if (viewer === undefined) waiting.push(fn);
  else fn();
}

/**
 * `{ internal: true }` for an admin, or an owner on her own page; `{}` for
 * anyone else.
 * @param {string} producerId
 * @returns {{ internal?: true }}
 */
export function internalMark(producerId) {
  return viewer?.role === "admin" || ownsBusiness(viewer, producerId) ? { internal: true } : {};
}

/** An owner or an admin: not someone who may join as a business. */
export function viewerHasBusinessRole() {
  return viewer?.role === "producer" || viewer?.role === "admin";
}
