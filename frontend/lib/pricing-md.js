// @ts-check
/**
 * Module:   pricing-md
 * Purpose:  The text of /pricing.md: the public price list for businesses in
 *           plain Markdown, so an AI agent can read the tiers, fees and limits
 *           without scraping the HTML page (MEH-2109, Ora `pricing-md`).
 * Touches:  nothing — pure. The route (app/pricing.md/route.js) passes the
 *           Hebrew `pricing.page` translator and the rescue-bag flag.
 * Does NOT: hold a word or a number. The words are the same `pricing.page.*`
 *           messages the page at /join/pricing renders, and the numbers are
 *           the ICU values of lib/pricing.js, so the two cannot disagree.
 *           The order follows the page.
 * Related:  app/[locale]/join/pricing/page.js · lib/pricing.js · ADR-042.
 * History:  MEH-2109 (creation).
 */
import { PRICING_PATH, UNMARKED_ORDERS_COUNT, comparisonRows, pricingCopyKey } from "@/lib/pricing";
import { SITE_URL } from "@/lib/env";

// What a business pays, by time: the three steps at the top of the page.
const STEPS = ["launch", "step2", "step3"];
const FREE_ITEMS = ["free_item_page", "free_item_found", "free_item_verified"];
export const FEE_ITEMS = ["fee_item_booking", "fee_item_group", "fee_item_order", "fee_item_bag", "fee_item_free"];
// MEH-3219 (B16): while rescue bags are off (production's default) the price
// list does not price a tool the business cannot see.
export const BAG_ONLY_ITEMS = ["fee_item_bag"];
// The questions a business asks about being charged, each a closed row
// (Sapir 23/12: keep the detail one tap away). What a business must know
// before choosing (price, percent, the month's threshold) is never in a row.
// The page and this file read the same list.
export const NOTES = ["notice", "money", "dispute", "change", "trial", "cancel", "unpaid"];

/**
 * @param {(key: string, values?: Record<string, string>) => string} t a translator for `pricing.page`
 * @param {boolean} bagsOn whether rescue bags are on (the page hides their prices when off)
 * @param {Record<string, string>} v the list's copy values (lib/pricing-today.js)
 * @param {ReturnType<typeof import("@/lib/pricing").comingPrices>} [coming] what the next list changes
 * @param {string | null} [launchEnds] the last day of the launch, while it has to be shown
 * @returns {string}
 */
export function buildPricingMd(t, bagsOn, v, coming = null, launchEnds = null) {
  const say = (/** @type {string} */ key) => t(pricingCopyKey(key, bagsOn), v);
  const bodyOf = (/** @type {string} */ k) =>
    say(`${k}_body`);
  const counted = UNMARKED_ORDERS_COUNT ? `${say("counted_body")} ${say("counted_unmarked")}` : say("counted_body");
  const list = (/** @type {string[]} */ keys) => keys.map((k) => `- ${say(k)}`);
  const section = (/** @type {string} */ title, /** @type {string[]} */ body) => [`## ${say(title)}`, "", ...body, ""];
  const feeItems = FEE_ITEMS.filter((k) => bagsOn || !BAG_ONLY_ITEMS.includes(k));
  const lines = [
    `# ${say("eyebrow")}: ${say("h1")}`,
    "",
    say("lead"),
    "",
    say("as_of"),
    "",
    ...STEPS.flatMap((k) => [`## ${say(`${k}_title`)}`, "", say(`${k}_body`), ""]),
    ...section("free_title", list(FREE_ITEMS)),
    `## ${say("results_title")}`,
    "",
    say("results_lead"),
    "",
    `| | ${say("fee_title")} | ${say("sub_title")} |`,
    "| --- | --- | --- |",
    ...comparisonRows(bagsOn).map(({ label, plain, sub }) => `| ${say(label)} | ${say(plain)} | ${say(sub)} |`),
    "",
    say("sub_always"),
    "",
    say("fee_off"),
    "",
    say("compare_body"),
    "",
    ...(coming
      ? [
          `### ${t("coming_title", { from: coming.from })}`,
          "",
          t("coming_lead"),
          "",
          ...coming.lines.map(({ key, to, was }) => `- ${t(`coming_${key}`, { to, was })}`),
          "",
        ]
      : []),
    ...section("early_title", [say("early_body"), ...(launchEnds ? ["", t("early_ends", { until: launchEnds })] : [])]),
    ...section("fee_more", [...list(feeItems), "", say("fee_note"), "", counted]),
    ...section("sub_more", [say("sub_example")]),
    ...NOTES.flatMap((k) => section(`${k}_title`, [bodyOf(k)])),
    ...section("never_title", [say("never_body")]),
    say("vat"),
    "",
    `[${SITE_URL}${PRICING_PATH}](${SITE_URL}${PRICING_PATH})`,
  ];
  return `${lines.join("\n")}\n`;
}
