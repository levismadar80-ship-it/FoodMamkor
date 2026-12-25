// @ts-check
/**
 * Module:   lib/pricing-copy-keys
 * Purpose:  The message keys outside `pricing.*` that may talk about price.
 * Does NOT: run in the browser: only __tests__/PricingCopyGuard.test.js reads
 *           it. It sits apart from lib/pricing.js because client components
 *           import that file, and a key named there counts as a message the
 *           browser needs (RouteMessagesScope.test.jsx).
 * Related:  lib/pricing.js
 * History:  MEH-4574 (moved out of lib/pricing.js, 24/12/2026).
 */

/**
 * Message keys OUTSIDE the `pricing.*` namespace that may talk about price
 * (fees, a subscription, what is free for how long). This is the list to
 * re-read when the model changes: every sentence the site says about money is
 * either under `pricing.*` or named here. PricingCopyGuard fails on a message
 * that uses pricing vocabulary and is in neither place.
 *
 * The chat's own answer is not a message key — it is in
 * backend/app/routers/chat.py and guarded by tests/test_chat_no_premium_promise.py.
 */
export const PRICING_COPY_KEYS = Object.freeze([
  "join.faq.a_cost",
  // MEH-4574: the price answer of /join/compare, from the newest price list.
  "join.compare_page.cost.early",
  "join.compare_page.cost.fee",
  "join.compare_page.cost.link",
  "join.compare_page.cost.money",
  "join.compare_page.cost.when",
  "join.compare_page.site.rows.cost.ours",
  "about_business.faq.cost.q",
  "about_business.faq.cost.a",
  "about_business.faq.revenue_model.a",
  // MEH-3197: the terms state the same promises as the price list (since MEH-4815 in the business terms).
  "terms_business.sections.pricing.free",
  "terms_business.sections.pricing.launch",
  "terms_business.sections.pricing.scope",
  "terms_business.sections.pricing.dispute",
  "terms_business.sections.pricing.early",
  "terms_business.sections.pricing.change",
  "terms_business.sections.pricing.threshold",
  "terms_business.sections.pricing.several_pages",
  "terms_business.sections.pricing.small",
  "terms_business.sections.pricing.refunded",
  "terms_business.sections.pricing.nochoice",
  "terms_business.sections.pricing.trial",
  "terms_business.sections.pricing.cancel",
  "terms_business.sections.pricing.unpaid",
  "terms_business.sections.pricing.vat",
  // MEH-3216: the order settings say a commission applies and send to the terms.
  "dashboard.producer.orders.settings.commission",
  // MEH-4423: the getting-paid guide says a fee applies per the price list and sends to the terms.
  "guides.getting_paid.body.s5",
  "guides.getting_paid.body.s6",
]);
