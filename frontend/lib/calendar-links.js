// @ts-check
/**
 * Module:   calendar-links
 * Purpose:  The two addresses that subscribe a calendar app to a feed: the
 *           iPhone's webcal: and Google Calendar's «add by URL»; and the
 *           address of the public events feed of a town.
 * Touches:  nothing (string building).
 * Does NOT: build a feed (backend services/event_feed.py, product_order_feed.py)
 *           or a file for one event (lib/event-ics.js).
 * Related:  components/EventsCalendarCard.jsx,
 *           components/dashboard/orders/OrderCalendarFeedCard.jsx
 * History:  MEH-3962 (the two links, in lib/order-feed.js); MEH-4467 (moved
 *           here, so a public page does not load the orders' schemas)
 */

import { SITE_URL } from "@/lib/env";

/** webcal: opens the iPhone's (and Outlook's) «subscribe» dialog. */
export function webcalHref(/** @type {string} */ url) {
  return url.replace(/^https?:/, "webcal:");
}

/** Google Calendar's «add by URL» with the link filled in. */
export function googleHref(/** @type {string} */ url) {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalHref(url))}`;
}

/** The coming events of a town, or of every town when none is picked. */
export function eventsFeedUrl(/** @type {string} */ city) {
  const query = city ? `?city=${encodeURIComponent(city)}` : "";
  return `${SITE_URL}/api/events/calendar.ics${query}`;
}
