// @ts-check
/**
 * MEH-4467 (Sapir 27/12/2026): the questions of /events and /experiences,
 * «איך זה עובד?» on all four «מה קורה» tabs. Kept apart from lib/hub-faq.js, as
 * lib/shopper-faq.js is, so the (whats-on) layout does not name the messages of
 * the other two tabs (RouteMessagesScope). Both namespaces stay on the server.
 */
import { HUB_FAQ_PATHS } from "@/lib/hub-faq-anchor";

export const WHATS_ON_FAQ = Object.freeze({
  events: { namespace: "events_faq", keys: ["signup", "pay", "cancel", "full", "called_off"], path: HUB_FAQ_PATHS.events },
  experiences: { namespace: "experiences_faq", keys: ["signup", "arranged", "pay", "cancel", "full"], path: HUB_FAQ_PATHS.experiences },
});
