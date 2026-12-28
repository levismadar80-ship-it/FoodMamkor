// @ts-check
/**
 * Module:   whats-on-feeds
 * Purpose:  The four public lists behind the home page's «מה קורה» strip, in
 *           one place: the browser's own read (components/HomeWhatsOn.jsx) and
 *           the server's seed (lib/whats-on-ssr.js) ask the same paths with
 *           the same parameters.
 * Does NOT: parse a row or build a card (HomeWhatsOn.jsx owns both).
 * History:  MEH-4110 (creation; the paths moved out of HomeWhatsOn.jsx).
 */

/** At most this many cards in a row: enough to scroll, short enough to stay a row. */
export const WHATS_ON_MAX_CARDS = 6;

/** MEH-2769: the baskets pilot is behind a build-time flag, off by default. */
const rescueOn = () => process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED === "true";
const always = () => true;

/**
 * @type {Readonly<Record<"event" | "experience" | "groupBuy" | "rescue",
 *   { endpoint: string, params?: Record<string, number>, enabled: () => boolean, sortKey: string }>>}
 *   `sortKey`: the row field that says when it happens (an ISO date or
 *   timestamp), which is what the server sorts by before it caps a list.
 */
export const WHATS_ON_FEEDS = Object.freeze({
  event: {
    endpoint: "/events/upcoming",
    params: { limit: WHATS_ON_MAX_CARDS },
    enabled: always,
    sortKey: "event_date",
  },
  experience: { endpoint: "/experiences", enabled: always, sortKey: "event_date" },
  groupBuy: { endpoint: "/group-buys", enabled: always, sortKey: "deadline" },
  rescue: { endpoint: "/rescue/offers", enabled: rescueOn, sortKey: "date" },
});
