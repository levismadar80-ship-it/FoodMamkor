// @ts-check
/**
 * Module:   mini-map-spread
 * Purpose:  Where to draw each pin of a business's own map so that no pin
 *           covers another. A pin with room stays on its point; one that would
 *           sit on another is moved the shortest way aside, in screen px.
 * Does NOT: change a point's coordinates, group pins (that is /map's
 *           markercluster), or touch Leaflet: MiniMap.jsx projects the points
 *           for the current zoom and applies the result to the icon's anchor,
 *           so zooming in brings every pin back to its place. Two points on
 *           the very same spot are the exception: they stay side by side.
 * Related:  components/MiniMap.jsx LocationPins
 * History:  MEH-953 follow-up (23/12/2026): a pickup point had 18 of its 24px
 *           free beside the shop's pin (axe target-size, WCAG 2.5.8).
 */

const GAP_PX = 2;
const STEP_PX = 2;
const DIRECTIONS = 16;
// The map is framed around its points, so a pin at the edge moves inwards. The
// margin stays under FitToPoints' 28px padding by half a small pin.
const FRAME_MARGIN_PX = 16;
const FRAME_MIN_HALF_PX = 100;

/** @typedef {{ x: number, y: number, size: number, primary?: boolean }} Pin centre and side, px; primary = the business's main point */

// Boxes, not circles: a tap lands on the pin's square, and axe measures it.
/** @param {Pin} a @param {Pin} b */
function covers(a, b) {
  const clear = (a.size + b.size) / 2 + GAP_PX;
  return Math.abs(a.x - b.x) < clear && Math.abs(a.y - b.y) < clear;
}

/** @param {number[]} values */
function frameOf(values) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const half = Math.max((high - low) / 2 + FRAME_MARGIN_PX, FRAME_MIN_HALF_PX);
  return { middle: (low + high) / 2, half };
}

/**
 * The nearest free spot around `pin`, trying first the side away from the pin
 * it sits on. Enough rings to pass every placed pin, so one always turns up.
 * @param {Pin} pin @param {Pin[]} placed @param {(spot: Pin) => boolean} inFrame
 */
function nearestFree(pin, placed, inFrame) {
  const neighbour = /** @type {Pin} */ (placed.find((other) => covers(pin, other)));
  const away = Math.atan2(pin.y - neighbour.y, pin.x - neighbour.x);
  const reach = placed.reduce((sum, other) => sum + 2 * (other.size + pin.size + GAP_PX), 0);
  let outside = null;
  for (let radius = STEP_PX; radius <= reach; radius += STEP_PX) {
    for (let i = 0; i < DIRECTIONS; i += 1) {
      // 0, +1, -1, +2, -2 … sixteenths of a turn from «away».
      const turn = (i % 2 ? 1 : -1) * Math.ceil(i / 2);
      const angle = away + (turn * 2 * Math.PI) / DIRECTIONS;
      const spot = { ...pin, x: pin.x + radius * Math.cos(angle), y: pin.y + radius * Math.sin(angle) };
      if (placed.some((other) => covers(spot, other))) continue;
      if (inFrame(spot)) return spot;
      outside ??= spot;
    }
  }
  return outside ?? pin;
}

/**
 * How far to draw each pin from its own point. The business's main point is
 * placed first and never moves, then larger pins, so a pickup pin gives way.
 * @param {Pin[]} pins
 * @returns {{ dx: number, dy: number }[]} in the order given
 */
export function spreadPins(pins) {
  const across = frameOf(pins.map((pin) => pin.x));
  const down = frameOf(pins.map((pin) => pin.y));
  /** @param {Pin} spot */
  const inFrame = (spot) =>
    Math.abs(spot.x - across.middle) <= across.half && Math.abs(spot.y - down.middle) <= down.half;

  /** @type {Pin[]} */
  const placed = [];
  /** @type {{ dx: number, dy: number }[]} */
  const moves = pins.map(() => ({ dx: 0, dy: 0 }));
  const order = pins.map((_, index) => index).sort((a, b) => Number(pins[b].primary ?? false) - Number(pins[a].primary ?? false) || pins[b].size - pins[a].size || a - b);
  for (const index of order) {
    const pin = pins[index];
    const spot = placed.some((other) => covers(pin, other)) ? nearestFree(pin, placed, inFrame) : pin;
    placed.push(spot);
    moves[index] = { dx: Math.round(spot.x - pin.x), dy: Math.round(spot.y - pin.y) };
  }
  return moves;
}
