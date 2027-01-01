// @ts-check
/**
 * Module:   help-topics
 * Purpose:  What /help shows, in order: two parts (customers, businesses),
 *           each with groups of questions the site already answers elsewhere,
 *           and, for businesses, the guides.
 * Does NOT: hold copy. A question's text stays in the FAQ it came from
 *           (shopper_faq, listing_questions.faq.events, listing_questions.faq.experiences, group_buys.faq, rescue.faq, about_business.faq,
 *           join.faq), so an answer is corrected once. `help.words.<id>` adds
 *           the words people search that the answer itself does not use.
 * Related:  app/[locale]/help/page.js (reads the text) ·
 *           lib/hub-faq.js, lib/business-faq.js, lib/owner-guides.js (the lists).
 * History:  Refs MEH-4467 (creation; Sapir 23/12/2026).
 */
import { BUSINESS_FAQ_CATEGORIES } from "@/lib/business-faq";
import { HUB_FAQ } from "@/lib/hub-faq";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { PRICING_PATH } from "@/lib/pricing";
import { rescueGuideLive } from "@/lib/tool-guides";
import { contactPageHref } from "@/lib/contact-topics";

/**
 * Message paths from the root. `id` is unique on the page.
 * @typedef {{ id: string, q: string, a: string, link?: { href: string, label: string } }} HelpTopic
 * @typedef {{ key: string, title: string, topics: HelpTopic[] }} HelpGroup
 */

/** The page an answer talks about, one tap away. @type {Record<string, { href: string, label: string }>} */
const LINKS = {
  "shoppers.payment_request": { href: contactPageHref(), label: "nav.footer.contact" },
  "shoppers.who": { href: "/about/badges", label: "nav.footer.badges" },
  "shoppers.my_area": { href: "/recommend", label: "nav.footer.recommend" },
  "business.cost": { href: PRICING_PATH, label: "pricing.link_full" },
  "business.orders": { href: ORDERS_GUIDE_PATH, label: "join.guide_link" },
};

/** @param {string} id @param {string} q @param {string} a @returns {HelpTopic} */
const topic = (id, q, a) => ({ id, q, a, ...(LINKS[id] ? { link: LINKS[id] } : {}) });

/** @param {keyof typeof HUB_FAQ} name @param {string} title @returns {HelpGroup} */
const hubGroup = (name, title) => ({
  key: name,
  title,
  topics: HUB_FAQ[name].keys.map((k) => {
    const path = `${HUB_FAQ[name].namespace}.items.${k}`;
    return topic(`${name}.${k}`, `${path}.q`, `${path}.a`);
  }),
});

// Three questions only /join answers; the rest of join.faq repeats the business FAQ.
/** @type {Record<string, string[]>} */
const FROM_JOIN = { control: ["leave"], time_effort: ["integrations", "orders"] };

/** @returns {HelpGroup[]} */
export function customerHelp() {
  return [
    hubGroup("shoppers", "help.general"),
    hubGroup("events", "nav.footer.events"),
    hubGroup("experiences", "nav.footer.experiences"),
    hubGroup("groupBuys", "nav.footer.group_buys"),
    // MEH-3004: /rescue answers 404 while the pilot is off.
    ...(rescueGuideLive() ? [hubGroup("rescue", "nav.footer.rescue")] : []),
  ];
}

/** @returns {HelpGroup[]} */
export function businessHelp() {
  return BUSINESS_FAQ_CATEGORIES.map((cat) => ({
    key: cat.key,
    title: `help.groups.${cat.key}`,
    topics: [
      ...cat.items.map(({ key }) => topic(`business.${key}`, `about_business.faq.${key}.q`, `about_business.faq.${key}.a`)),
      ...(FROM_JOIN[cat.key] ?? []).map((k) => topic(`business.${k}`, `join.faq.q_${k}`, `join.faq.a_${k}`)),
    ],
  }));
}
