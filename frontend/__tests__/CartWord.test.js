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

// Real baskets, a study's basket of vegetables, and surprise bags in the
// privacy policy, on the price page («סל ששמור ללקוח») and in what the AI
// assistant needs to reserve one («לשריון סל», MEH-4467), and the worth of a
// surprise bag on the card of a change the assistant prepared (MEH-4900): not
// the site's cart.
const REAL_BASKET = new Set(["privacy.sections.retention.body", "about.img.story_alt", "about_why_local.money_body", "pricing.page.counted_unmarked", "pricing.page.counted_body", "dashboard.producer.images.ideas.fresh.second", "mcp_docs.sections.customers.phone", "owner_assistant.change.fields.value_min_ils", "owner_assistant.change.fields.value_max_ils"]);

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
        !value.includes("הפתעה") && !ABOUT_BAGS.test(at) && !REAL_BASKET.has(at)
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
});
