// @ts-check
/**
 * File:     __tests__/CartWord.test.js
 * Module:   CartWord — one word for the cart, on every screen
 * Purpose:  MEH-4467, 24/12. The cart is «עגלה» on its own page and in the
 *           shop, but eight older sentences still said «סל», which on this site
 *           is the surprise bag («סל הפתעה»). A person told to empty «סל» looks
 *           for a bag. This reads every sentence in he.json that says «סל» and
 *           is not about surprise bags.
 * Not seen: Hebrew written in Python (emails), and a sentence under a bag key
 *           that means the cart.
 * Related:  messages/he.json · docs/COPY_STYLE.md
 * Source-text test by nature (rule MEH-3531 allows it for a config shape).
 */
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";

const BAG_WORD = /(?<![א-ת])[ובהלמשכ]{0,3}סל(?:ים|י)?(?![א-ת])/u;
const ABOUT_BAGS = /rescue|bag/i;

// The text of a consent people already gave, and the privacy policy: both are
// legal wording with a recorded version, so they change only with the owner.
const LEGAL_TEXT = new Set([
  "producer.detail.order_sheet.cart_reminder_hint",
  "settings.profile.cart_reminder.body",
  "privacy.sections.cookies.storage_outro",
]);

// Real baskets, a study's basket of vegetables, and surprise bags in the
// privacy policy and on the price page («סל ששמור ללקוח»): not the site's cart.
const REAL_BASKET = new Set(["privacy.sections.retention.body", "about.img.story_alt", "about_why_local.money_body", "pricing.page.counted_unmarked", "dashboard.producer.images.ideas.fresh.second"]);

/** @returns {string[]} */
function cartSaidAsBag(/** @type {any} */ messages) {
  /** @type {string[]} */
  const out = [];
  const walk = (/** @type {any} */ node, /** @type {string} */ path) => {
    for (const [key, value] of Object.entries(node)) {
      const at = path ? `${path}.${key}` : key;
      if (value && typeof value === "object") walk(value, at);
      else if (
        typeof value === "string" && BAG_WORD.test(value) &&
        !value.includes("הפתעה") && !ABOUT_BAGS.test(at) && !LEGAL_TEXT.has(at) && !REAL_BASKET.has(at)
      ) out.push(at);
    }
  };
  walk(messages, "");
  return out.sort();
}

describe("the cart is «עגלה», «סל» is only the surprise bag", () => {
  it("self-test: finds the cart called «סל», and leaves the bags alone", () => {
    expect(cartSaidAsBag({ cart: { full: "רוקנו סל אחר" } })).toEqual(["cart.full"]);
    expect(cartSaidAsBag({ logo: { where: "בחנות שלכם ובדף הסל" } })).toEqual(["logo.where"]);
    expect(cartSaidAsBag({ rescue: { title: "הסל נמסר" }, a: { b: "סל הפתעה", c: "סלט ירוק" } })).toEqual([]);
  });

  it("no sentence on the site calls the cart «סל»", () => {
    expect(cartSaidAsBag(he)).toEqual([]);
  });

  it("the legal texts left out still exist and still say «סל»", () => {
    for (const path of LEGAL_TEXT) {
      const value = path.split(".").reduce((/** @type {any} */ n, k) => n[k], he);
      expect(value, path).toMatch(BAG_WORD);
    }
  });
});
