// @ts-check
/**
 * Module:   pricing
 * Purpose:  The one place the site reads its prices from — subscription,
 *           booking commissions (with and without a subscription), the results threshold and
 *           the notice period — plus the list of message keys that are
 *           allowed to talk about price at all.
 * Touches:  the clock, in currentPriceList() only — a prerendered page goes
 *           through lib/pricing-today.js. No React, no fetch, no env.
 * Does NOT: own the WORDS (they live in messages/{he,en}.json and take these
 *           numbers as ICU values), bill anyone, or decide which tool a
 *           business may use — nothing is charged today (`phase: "launch"`).
 *           Does NOT own the RULES either: those are ADR-042. Changing a
 *           number here is allowed without a new ADR; changing a rule is not.
 * Related:  docs/decisions/ADR-042-revenue-model-v3.md (the rules) ·
 *           docs/PRICING.md (the same numbers for people — the guard keeps the
 *           two equal) · __tests__/PricingCopyGuard.test.js (the guard) ·
 *           app/[locale]/join/pricing/page.js (the public price list).
 * History:  MEH-3166 (creation, 2026-11-14).
 *
 * WHY THIS EXISTS. Before it, «חינם, בלי עמלות» was hand-written in 19
 * separate strings and once more in the chat prompt, so changing the model
 * meant searching the whole site and hoping nothing was missed. The rule from
 * here on: a number is written once, here; a sentence about price lives under
 * `pricing.*` or in a key listed in PRICING_COPY_KEYS (pricing-copy-keys.js); the guard fails on
 * anything else.
 *
 * CHANGING A PRICE. Prices are set in backend/app/pricing.py, then
 * `python scripts/shared_constants.py` regenerates the copy this file reads.
 * Do not edit a version that businesses may already have agreed to. Add a new
 * entry to PRICE_LISTS with its own `version` and a future `effective_from`
 * — the Stripe rule (a price is never edited, a new one is created). The site
 * switches to it by itself on that Israel day (MEH-3180), like the server.
 */

import SHARED from "@/lib/server-constants.json";
import { israelToday } from "@/lib/israel-date";
import { agorotToShekels as shekels } from "@/lib/money";
import { MARKET } from "@/lib/site-region";  // MEH-4444
import { numberFormat } from "@/lib/intl-cache";

// The numbers are the server's (backend/app/pricing.py PRICE_LISTS, what the
// ledger computes with), read in agorot from the generated
// server-constants.json and shown here in shekels. Only what the server does
// not hold is added here: the currency and the worked example's price.
function fromServer(pl) {
  return Object.freeze({
    version: pl.version,
    effectiveFrom: pl.effective_from,
    // The day the site first showed the list; the page prints this one.
    publishedOn: pl.published_on ?? pl.effective_from,
    currency: MARKET.currency,  // MEH-4444
    // "launch" = everything is free for every business and nothing is billed
    // (pricing.py BILLING_PHASE).
    phase: SHARED.billing_phase,
    subscription: Object.freeze({
      monthly: shekels(pl.subscription_monthly_agorot),
      yearly: shekels(pl.subscription_yearly_agorot),
    }),
    commission: Object.freeze({
      // Paid event / experience registration, closed group-buy order.
      paidBookingPercent: pl.paid_booking_percent,
      // A rescue bag marked as collected.
      rescueBagFee: shekels(pl.rescue_bag_fee_agorot),
    }),
    // A subscriber pays the subscription AND a reduced commission (Sapir
    // 14/11: no monthly cap; the subscription lowers the commission).
    subscriberCommission: Object.freeze({
      paidBookingPercent: pl.subscriber_booking_percent,
      rescueBagFee: shekels(pl.subscriber_bag_fee_agorot),
    }),
    // The first ₪ of a month's PAID bookings that carry no commission; it is
    // only on what is above them (Sapir 25/12).
    thresholdPaidBookingsPerMonth: shekels(pl.threshold_paid_bookings_agorot),
    // A month's charge under this many shekels joins the next month's (Sapir 25/12).
    minCharge: shekels(pl.min_charge_agorot),
    noticeDays: pl.notice_days,
    // MEH-3197: months a launch-period joiner pays the subscriber's rates.
    launchJoinerMonths: pl.launch_joiner_months,
    disputeDays: pl.dispute_days,
    priceChangeNoticeDays: pl.price_change_notice_days,
    trialDays: pl.trial_days,
    // A busy month (shekels) where the subscription is the cheaper track; fixed, so a
    // lower threshold does not move it. PricingCopyGuard checks it is cheaper.
    exampleBusyMonth: 5000,
  });
}

// Oldest first.
const PRICE_LISTS = Object.freeze(
  Object.values(SHARED.price_lists)
    .map(fromServer)
    .sort((a, b) => a.version - b.version),
);

/**
 * The newest list that has taken effect by `day` (`YYYY-MM-DD`, Israel); the
 * first list for an earlier day. Same rule as the server's price_list_on().
 */
export function priceListOn(day, lists = PRICE_LISTS) {
  return lists.filter((pl) => pl.effectiveFrom <= day).at(-1) ?? lists[0];
}

/** The newest price list, in force or announced: for a sentence about future charges. */
export function latestPriceList(lists = PRICE_LISTS) {
  return lists.at(-1);
}

/** The price list in force today. */
export function currentPriceList() {
  // eslint-disable-next-line no-restricted-syntax -- a price list's start day; a prerendered page reads it through the cached lib/pricing-today.js, which the build enforces
  return priceListOn(israelToday());
}

/**
 * The list that will replace today's, or null. Business terms §4 «change» promise it on
 * the price page before it applies.
 * @param {string} day `YYYY-MM-DD`, Israel
 */
function nextPriceList(day, lists = PRICE_LISTS) {
  return lists.find((pl) => pl.effectiveFrom > day) ?? null;
}

/** «2027-07-01» as «1.7.2027». */
function listDay(/** @type {string} */ iso) {
  const [year, month, day] = iso.split("-");
  return `${Number(day)}.${Number(month)}.${year}`;
}

// Every value of a list a business may read about, and its line in
// `pricing.page` (`coming_<key>`). PricingNextList.test.jsx fails when a value
// of the list has no line here.
const SHOWN_VALUES = [
  "percent",
  "subPercent",
  "monthly",
  "yearly",
  "threshold",
  "minCharge",
  "bagFee",
  "subBagFee",
  "disputeDays",
  "trialDays",
  "earlyMonths",
  "noticeDays",
  "priceChangeDays",
];
const BAG_VALUES = ["bagFee", "subBagFee"];

/**
 * What the coming list changes, for the price page.
 * @param {string} day `YYYY-MM-DD`, Israel
 * @param {boolean} bagsOn `rescueBagsEnabled()`
 * @returns {{ from: string, lines: { key: string, to: string, was: string }[] } | null}
 */
export function comingPrices(day, bagsOn, lists = PRICE_LISTS) {
  const next = nextPriceList(day, lists);
  if (!next) return null;
  /** @type {Record<string, string>} */
  const was = pricingCopyValues(priceListOn(day, lists));
  /** @type {Record<string, string>} */
  const to = pricingCopyValues(next);
  const lines = SHOWN_VALUES.filter((key) => was[key] !== to[key] && (bagsOn || !BAG_VALUES.includes(key))).map(
    (key) => ({ key, to: to[key], was: was[key] }),
  );
  return lines.length > 0 ? { from: listDay(next.effectiveFrom), lines } : null;
}

/**
 * The last day of the launch period as «31.5.2027», while the price page has to
 * show it: from the day it was published until the launch is over (business
 * terms §4 «early»). Null while no end is set.
 * @param {string} day `YYYY-MM-DD`, Israel
 * @param {{ launch_last_day: string | null, launch_end_published_on: string | null }} [set]
 */
export function launchEnd(day, set = SHARED) {
  const last = set.launch_last_day;
  const published = set.launch_end_published_on;
  if (!last || !published || day < published || day > last) return null;
  return listDay(last);
}

/** A percent or a shekel fee as whole hundredths: in JS 3 − 2.6 is not 0.4. */
const hundredths = (/** @type {number} */ n) => Math.round(n * 100);

/**
 * Paid bookings a month (₪) from which subscribing is the cheaper choice: the
 * amount with no commission + monthly / (percent − subscriber percent), rounded
 * up to the next 50.
 */
function subscriptionBreakEven(list) {
  const saved =
    hundredths(list.commission.paidBookingPercent) - hundredths(list.subscriberCommission.paidBookingPercent);
  const exact = list.thresholdPaidBookingsPerMonth + (hundredths(list.subscription.monthly) * 100) / saved;
  return Math.ceil(exact / 50) * 50;
}

/**
 * Monthly commissions (₪) from which the subscription is the cheaper choice
 * for EVERY kind of booking: a subscriber pays monthly + a share of the plain
 * commission (list 2: 3/5 on a percent booking, 1/2 on a bag), so the amount is
 * the first 10 above monthly / (1 − the larger share), where both cost the same.
 */
function subscriptionBreakEvenFees(list) {
  const sameCost = (/** @type {number} */ plain, /** @type {number} */ reduced) =>
    (list.subscription.monthly * hundredths(plain)) / (hundredths(plain) - hundredths(reduced));
  const exact = Math.max(
    sameCost(list.commission.paidBookingPercent, list.subscriberCommission.paidBookingPercent),
    sameCost(list.commission.rescueBagFee, list.subscriberCommission.rescueBagFee),
  );
  return (Math.floor(exact / 10) + 1) * 10;
}

/**
 * The ICU values every pricing sentence takes. Strings, not numbers, so a
 * message renders «49» in every locale instead of a locale-formatted number.
 * Pass the whole object to `t()` — a message uses the ones it names.
 */
export function pricingCopyValues(list = currentPriceList()) {
  // The month of the «when do I pay» example: far enough over the threshold for
  // its commission to be collected at either rate (over minCharge).
  // Computed, so it stays true when a price changes.
  const monthAbove = list.thresholdPaidBookingsPerMonth * 3;
  const bigMonth = list.exampleBusyMonth;
  // The commission is only on the part above the threshold.
  const commissionOn = (/** @type {number} */ month, /** @type {number} */ percent) =>
    ((month - list.thresholdPaidBookingsPerMonth) * percent) / 100;
  return {
    // «14.11.2026» — the day the site first showed this list.
    asOf: listDay(list.publishedOn),
    // «עכשיו: 0»: nothing is charged during the launch. That is launch copy, so
    // the backend's BILLING_PHASE cannot move while it stands (MEH-4459).
    nowFee: "0",
    monthly: String(list.subscription.monthly),
    yearly: String(list.subscription.yearly),
    percent: String(list.commission.paidBookingPercent),
    bagFee: String(list.commission.rescueBagFee),
    subPercent: String(list.subscriberCommission.paidBookingPercent),
    subBagFee: String(list.subscriberCommission.rescueBagFee),
    // Monthly paid bookings (₪) above which the subscription costs less than
    // the plain commission, rounded up to the next 50. Computed, never typed.
    breakEven: numberFormat("en-US").format(subscriptionBreakEven(list)),
    // «כשהעמלות מגיעות ל-100 ₪ בחודש»: true for percent bookings and for bags alike.
    breakEvenFees: String(subscriptionBreakEvenFees(list)),
    // «1,000»: one fixed grouping, so it reads the same in every locale.
    threshold: numberFormat("en-US").format(list.thresholdPaidBookingsPerMonth),
    monthAbove: numberFormat("en-US").format(monthAbove),
    monthAboveFee: numberFormat("en-US").format(commissionOn(monthAbove, list.commission.paidBookingPercent)),
    monthAboveSubFee: numberFormat("en-US").format(
      commissionOn(monthAbove, list.subscriberCommission.paidBookingPercent)
    ),
    // The same month on a subscription: the fee and the lower commission.
    monthAboveSub: numberFormat("en-US").format(
      list.subscription.monthly + commissionOn(monthAbove, list.subscriberCommission.paidBookingPercent)
    ),
    bigMonth: numberFormat("en-US").format(bigMonth),
    bigMonthPlain: numberFormat("en-US").format(commissionOn(bigMonth, list.commission.paidBookingPercent)),
    bigMonthSub: numberFormat("en-US").format(
      list.subscription.monthly + commissionOn(bigMonth, list.subscriberCommission.paidBookingPercent)
    ),
    minCharge: String(list.minCharge),
    trialDays: String(list.trialDays),
    noticeDays: String(list.noticeDays),
    earlyMonths: String(list.launchJoinerMonths),
    disputeDays: String(list.disputeDays),
    priceChangeDays: String(list.priceChangeNoticeDays),
    // MEH-4467: business terms §4 «unpaid», days to settle after the reminder.
    // Not on a price list (list 1 is frozen): a deadline, not a price.
    unpaidDays: String(SHARED.unpaid_settle_days),
  };
}

/** Where the public price list lives. One constant, so a move is one edit. */
export const PRICING_PATH = "/join/pricing";

/**
 * MEH-3219 (B16): pricing sentences that mention rescue bags each have a twin
 * without them, used while the rescue-bag pilot is off. PricingCopyGuard
 * fails when a `pricing.page` sentence mentions bags and is not listed here.
 */
export const RESCUE_COPY_KEYS = Object.freeze(["counted_body", "counted_unmarked", "early_body", "unpaid_body"]);

/** Is «an order you did not mark is counted» on the price page and its .md (MEH-3180)? */
export const UNMARKED_ORDERS_COUNT = SHARED.unmarked_orders_count;

/**
 * @param {string} key a key under `pricing.page`
 * @param {boolean} bagsOn `rescueBagsEnabled()`
 */
export function pricingCopyKey(key, bagsOn) {
  return !bagsOn && RESCUE_COPY_KEYS.includes(key) ? `${key}_no_rescue` : key;
}

/**
 * The comparison table «without a subscription / with one», as message keys:
 * one list for /join/pricing and for /pricing.md, so a row cannot be in only one.
 * @param {boolean} bagsOn `rescueBagsEnabled()`
 * @returns {{ label: string, plain: string, sub: string, big?: boolean }[]}
 */
export const comparisonRows = (bagsOn) => [
  { label: "table_monthly", plain: "table_none", sub: "table_sub_price" },
  { label: "table_fee", plain: "table_fee_plain", sub: "table_fee_sub", big: true },
  ...(bagsOn ? [{ label: "table_bag", plain: "table_bag_plain", sub: "table_bag_sub" }] : []),
  { label: "table_month", plain: "table_month_plain", sub: "table_month_sub" },
  { label: "table_big", plain: "table_big_plain", sub: "table_big_sub" },
];
