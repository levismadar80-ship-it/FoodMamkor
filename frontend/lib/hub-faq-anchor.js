// @ts-check
/**
 * MEH-3949: the id of the FAQ section, the target of every HubFaqLink.
 * MEH-4406: its own module so a page can render HubFaq without importing the
 * hub lists in lib/hub-faq.js (whose namespace strings the route-messages scan
 * would count as reads of the page).
 */
export const HUB_FAQ_ANCHOR = "faq";

/** The hub each «איך זה עובד?» link opens, kept beside the anchor so the link
 * (a client component) never imports the lists of questions. */
export const HUB_FAQ_PATHS = Object.freeze({
  groupBuys: "/group-buys",
  rescue: "/rescue",
  events: "/events",
  experiences: "/experiences",
});
