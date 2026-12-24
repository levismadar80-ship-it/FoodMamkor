// @ts-check
/**
 * Module:   drag-release
 * Purpose:  Tell what a finger meant when it let go: how fast it was still
 *           moving, and whether a sheet dragged down should close.
 * Does NOT: listen to touches or move anything (lib/use-drag-to-close.js,
 *           components/MapBottomSheet.jsx do).
 * History:  MEH-4467 (a quick flick used to do nothing unless it was also long).
 */

// Only the last moment counts: a slow drag that ends in a stop is not a flick.
const RECENT_MS = 100;
/** px per ms at release from which a movement is a flick. */
const FLICK_VELOCITY = 0.4;
/** A flick shorter than this is a shaky tap. */
const FLICK_MIN_PX = 24;
/** A slow drag closes a sheet once it is this far down. */
const DRAG_CLOSE_PX = 80;

/** @typedef {{ y: number, t: number }} DragSample */

/**
 * Add a touch position and drop the ones too old to say how the finger ends.
 * @param {DragSample[]} samples
 * @param {DragSample} next
 * @returns {DragSample[]}
 */
export function addDragSample(samples, next) {
  return [...samples.filter((s) => next.t - s.t <= RECENT_MS), next];
}

/**
 * Speed when the finger left the screen, px per ms, positive = downwards.
 * @param {DragSample[]} samples
 * @param {number} now release time, same clock as the samples
 */
export function releaseVelocity(samples, now) {
  const recent = samples.filter((s) => now - s.t <= RECENT_MS);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent[recent.length - 1];
  // Divided by the time up to the release, so a pause before letting go slows it.
  return (last.y - first.y) / Math.max(now - first.t, 1);
}

/**
 * -1 = flicked up, 1 = flicked down, 0 = not a flick.
 * @param {number} dy total movement, positive = downwards
 * @param {number} velocity from releaseVelocity
 */
export function flickDirection(dy, velocity) {
  if (Math.abs(dy) < FLICK_MIN_PX || Math.abs(velocity) < FLICK_VELOCITY) return 0;
  // Dragged one way and flicked back: the last movement is what was meant.
  return velocity > 0 ? 1 : -1;
}

/**
 * @param {number} dy total movement, positive = downwards
 * @param {number} velocity from releaseVelocity
 */
export function shouldCloseSheet(dy, velocity) {
  const flick = flickDirection(dy, velocity);
  if (flick !== 0) return flick > 0 && dy > 0;
  return dy > DRAG_CLOSE_PX;
}
