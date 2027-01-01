// MEH-4467: a sentence that asks people to write to us gives them the link.
// The bag rating form and the group-buy block said «כתבו לנו» with nothing to
// press. A new sentence either holds a link tag, or names here where the link
// beside it is; the place is checked, so a link that is taken away is found.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

import he from "../messages/he.json";

const ASK = /(?:כתבו|לכתוב|פנו|לפנות|צרו קשר|ליצור קשר|דברו|לדבר) ?(?:לנו|אלינו|איתנו)/;
const LINKED = /<(\w+)>[^<]*(?:כתבו|לכתוב|פנו|לפנות|צרו קשר|ליצור קשר|דברו|לדבר)[^<]*<\/\1>/;
const CONTACT = /ContactUs|contactPageHref\(|href="\/contact/;

/** The sentence's key → the file that shows it with the link, and the link there. */
const LINK_BESIDE = /** @type {Record<string, [string, string | RegExp]>} */ ({
  "auth.register.producer.identity_check.body_unowned": ["components/RegisterIdentityCheck.jsx", CONTACT],
  "auth.register.producer.identity_check.request_failed": ["components/RegisterIdentityCheck.jsx", CONTACT],
  "account.email_bounced.body_oauth": ["components/producer/EmailBouncedBanner.jsx", CONTACT],
  "error.dead_link_body": ["components/DeadEmailLink.jsx", CONTACT],
  "error.api.group_buy_join_blocked_no_shows": ["components/group-buy/GroupBuyJoinError.jsx", CONTACT],
  "error.api.claim_phone_code_daily_cap": ["app/[locale]/claim/ClaimPhoneCode.jsx", "<ContactUs"],
  "error.api.claim_no_phone": ["app/[locale]/claim/ClaimPhoneCode.jsx", "<ContactUs"],
  "claim.phone.not_mine": ["app/[locale]/claim/ClaimPhoneCode.jsx", "<ContactUs"],
  "claim.invalid.body": ["app/[locale]/claim/ClaimClient.jsx", "<ContactUs"],
  "claim.claimed.body": ["app/[locale]/claim/ClaimClient.jsx", "<ContactUs"],
  "draft_preview.invalid.body": ["app/[locale]/draft-preview/[token]/DraftPreviewClient.jsx", CONTACT],
  "owner_invite.invalid.body": ["app/[locale]/owner-invite/OwnerInviteClient.jsx", CONTACT],
  "help.empty_body": ["app/[locale]/help/HelpClient.jsx", CONTACT],
  "dashboard.producer.load_error.body": ["app/[locale]/producer/dashboard/page.js", CONTACT],
  "dashboard.producer.status.inactive.body": ["app/[locale]/producer/dashboard/page.js", "status.inactive.support_cta"],
  "guides.business_story.body.s8": ["components/GuideArticle.jsx", "<GuideHelpLine"],
  "orders_guide.faq_hard_a": ["app/[locale]/join/orders/page.js", CONTACT],
  "pricing.page.counted_body": ["app/[locale]/join/pricing/page.js", "contact\n"],
  "pricing.page.counted_body_no_rescue": ["app/[locale]/join/pricing/page.js", "contact\n"],
  "pricing.page.dispute_body": ["app/[locale]/join/pricing/page.js", "contact\n"],
  "dashboard.producer.welcome_card.question": ["components/producer/OwnerWelcomeCard.jsx", "onClick={onSupport}"],
  "terms.sections.orders.p10": ["app/[locale]/terms/page.js", CONTACT],
  "terms.sections.orders.p11": ["app/[locale]/terms/page.js", CONTACT],
  "terms.sections.conduct.p5": ["app/[locale]/terms/page.js", CONTACT],
  "privacy.sections.third_parties.items.anthropic": ["app/[locale]/privacy/page.js", "mailto:"],
  "guides.article.help_link": ["components/GuideHelpLine.jsx", "<Link href={href}"],
  // A passing message on any page: the link is the footer's. /map has no footer.
  "error.mapper.server_ref": ["components/Footer.jsx", CONTACT],
});

/** Not our words to a visitor on a page of the site. */
const NOT_ON_A_PAGE = {
  "admin.help.topics.requests.steps.0": "the admin's own help, about what people wrote to us",
  "error.api.orders_month_too_many": "the owner's AI app reads it; the card has its own line",
  "error.api.rescue_two_uncollected_blocked": "apps read it; the site shows rescue.errors.blocked, with a link",
  "rescue.dashboard.leftover_share_text": "a business speaks to its own followers",
  "seo.contact.description": "the search result of the contact page itself",
  "dashboard.producer.orders.sold_out.tell_text": "a business writes to its own customer",
};

/** @param {any} node @param {string} [path] @returns {[string, string][]} */
function strings(node, path = "") {
  if (typeof node === "string") return [[path, node]];
  return Object.entries(node).flatMap(([key, value]) => strings(value, path ? `${path}.${key}` : key));
}

// A label («כתבו לנו», «דברו איתנו ←») is itself the text of a link.
const isLabel = (/** @type {string} */ text) => !/[.,?:!]/.test(text) && text.split(" ").length <= 4;
const asksWithoutLink = (/** @type {string} */ text) => ASK.test(text) && !LINKED.test(text) && !isLabel(text);
const asking = strings(he).filter(([, text]) => asksWithoutLink(text)).map(([key]) => key);

describe("«כתבו לנו» comes with a link", () => {
  it("control: a sentence without a link is found, one with a link is not", () => {
    expect(asksWithoutLink("היה משהו לא בסדר? כתבו לנו.")).toBe(true);
    expect(asksWithoutLink("היה משהו לא בסדר? <contact>כתבו לנו</contact>.")).toBe(false);
    expect(asksWithoutLink("<b>שימו לב</b>, כתבו לנו.")).toBe(true);
  });

  it("every sentence that asks is known", () => {
    const known = [...Object.keys(LINK_BESIDE), ...Object.keys(NOT_ON_A_PAGE)];
    expect(asking.filter((key) => !known.includes(key))).toEqual([]);
    expect(known.filter((key) => !asking.includes(key))).toEqual([]);
  });

  it("the link beside the sentence is still there", () => {
    const gone = Object.entries(LINK_BESIDE).filter(([, [file, link]]) => {
      const path = join(process.cwd(), file);
      if (!existsSync(path)) return true;
      const source = readFileSync(path, "utf8");
      return !(typeof link === "string" ? source.includes(link) : link.test(source));
    });
    expect(gone).toEqual([]);
  });
});
