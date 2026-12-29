// @ts-check
/**
 * MEH-3737: which questions each hub list shows under it, in order. The keys
 * name `items.<key>` in the messages namespace of each list. Kept here, not in
 * the page files, so the test reads the same lists the pages render.
 */
import { HUB_FAQ_PATHS } from "@/lib/hub-faq-anchor";
import { SHOPPER_FAQ } from "@/lib/shopper-faq";
import { WHATS_ON_FAQ } from "@/lib/whats-on-faq";

export const HUB_FAQ = Object.freeze({
  groupBuys: { namespace: "group_buys.faq", keys: ["what", "pay", "miss", "cancel", "pickup", "no_show", "mine"], path: HUB_FAQ_PATHS.groupBuys },
  rescue: { namespace: "rescue.faq", keys: ["buy", "contents", "allergens", "pay", "cancel", "no_show", "mine"], path: HUB_FAQ_PATHS.rescue },
  // 27/12/2026: the two tabs the (whats-on) layout renders (lib/whats-on-faq.js).
  ...WHATS_ON_FAQ,
  // MEH-4406: the shopper FAQ on /about (lib/shopper-faq.js).
  shoppers: SHOPPER_FAQ,
});
