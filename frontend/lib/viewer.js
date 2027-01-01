// @ts-check
/**
 * Module:   viewer
 * Purpose:  Who is looking, for the counting code only: an owner on her own
 *           page and an admin are not visitors. The server already leaves them
 *           out of a business's numbers; the PostHog events are not sent for
 *           them at all (MEH-4467). Not a mark on the event: an address plus
 *           "this is its owner" would tell PostHog whose browser it is.
 * Touches:  reads whether localStorage holds a session token. Stores nothing.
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
 * Runs `fn` for a visitor of this business; never for its owner or an admin.
 * A guest (no session token) is a visitor at once, so nothing is lost if she
 * leaves early. With a token it waits for /auth/me, and while the server
 * cannot be reached nothing is counted: who she is is not known.
 * @param {string} producerId
 * @param {() => void} fn
 */
export function ifVisitor(producerId, fn) {
  if (viewer === undefined && hasToken()) waiting.push(() => ifVisitor(producerId, fn));
  else if (viewer?.role !== "admin" && !ownsBusiness(viewer ?? null, producerId)) fn();
}

function hasToken() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the session token, read to pick a code path; it is never painted
    return Boolean(localStorage.getItem("token"));
  } catch {
    // cannot read: treated as a guest
    return false;
  }
}

/** An owner or an admin: not someone who may join as a business. */
export function viewerHasBusinessRole() {
  return viewer?.role === "producer" || viewer?.role === "admin";
}
