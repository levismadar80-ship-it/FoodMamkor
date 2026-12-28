// @ts-check
/**
 * Module:   tool-guides
 * Purpose:  The addresses of the «how it works» pages for surprise bags and
 *           group buys (MEH-4316), so each page and its entry points (the
 *           /join tool list, the dashboard «מדריכים» group, the tool's own
 *           dashboard screen) share one place. The orders page has its own
 *           (lib/orders-guide.js), with the numbers its copy states.
 * History:  MEH-4316 (creation, 2026-12-04).
 */

export const RESCUE_GUIDE_PATH = "/join/rescue";
export const GROUP_BUYS_GUIDE_PATH = "/join/group-buys";

/**
 * Whether the surprise-bags guide is shown: the same flag as
 * `rescueBagsEnabled` in lib/rescue.js. Read here, not imported from there,
 * so the guides pages and /join/rescue don't pull in lib/rescue and the
 * message namespaces its imports read (RouteMessagesScope.test.jsx).
 * @returns {boolean}
 */
export function rescueGuideLive() {
  return process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED === "true";
}
