import { heBadgeCopy } from "./helpers/he-badge-copy";
import { describe, it, expect } from "vitest";
import {
  BADGE_CONFIG,
  BADGE_PRIORITY,
  allBadges,
  topBadges,
  badgeCount,
  cardBadges,
  SEASON_BADGES,
  CARD_HIDDEN_BADGES,
} from "@/lib/badges";

describe("BADGE_PRIORITY", () => {
  it("matches the Phase B fold order", () => {
    // MEH-1259: "organic" removed from the priority list (badge hidden).
    // MEH-1492: recommended drops below license (fact before opinion).
    expect(BADGE_PRIORITY).toEqual([
      "verified",
      "recommended",
      // MEH-4339: up from last — the owner badge a narrow card is sure to show.
      "reservist_owned",
      "new",
      "grass_fed",
      // MEH-1508 chunk 3ב-2: the whole-business declarations lead the diet run.
      "vegan_all",
      "vegetarian_all",
      "gluten_free",
      "vegetarian",
      "vegan",
      "lactose_free",
      // MEH-1934: the new diet badge joins the diet run, after lactose_free —
      // where every other diet badge already sits relative to kosher/delivery.
      // Only the top 2 reach a card, so position is load-bearing and is pinned
      // deliberately. (MEH-2047 withdrew its low_carb sibling from this run.)
      "no_added_sugar",
      "kosher",
      // MEH-4159: document-backed product facts sit with kashrut.
      "cert_organic",
      "cert_olive_oil_lab",
      "cert_olive_oil_board",
      "delivery",
      // MEH-2716: earned this month, after the product facts.
      "rescue_saving",
      // MEH-4159: a calendar fact, after what the business did.
      "in_season_oil",
      "in_season_honey",
      // MEH-4406: fruit or vegetables in season by the product list.
      "in_season_fruit",
      "in_season_veg",
    ]);
  });

  // MEH-1846: absence assertion. The array check above would still pass if
  // "products" were reintroduced at a position this test happens not to pin,
  // and it says nothing about BADGE_CONFIG. These two do, and they are the
  // pair that fails if the key comes back through either door.
  it("carries no products key, in either structure (MEH-1846)", () => {
    expect(BADGE_PRIORITY).not.toContain("products");
    expect(Object.keys(BADGE_CONFIG)).not.toContain("products");
    // MEH-1934: 11 → 13 (no_added_sugar + low_carb); MEH-2047: 13 → 12, low_carb
    // withdrawn as an undefined nutrition claim. Both numbers move together
    // on purpose — allBadges() iterates BADGE_PRIORITY while the tooltips live
    // in BADGE_CONFIG, so a badge present in one and absent from the other is
    // either never rendered or rendered undefined. This pin caught exactly that
    // during MEH-1934, when BADGE_PRIORITY was left un-updated.
    // MEH-1508 chunk 3ב-2: 11 → 13 (vegan_all + vegetarian_all), both together.
    // MEH-2693: 13 → 14 (reservist_owned), both together.
    // MEH-2716: 14 → 15 (rescue_saving), both together.
    // MEH-4406: 20 → 22 (in_season_fruit, in_season_veg), both together.
    expect(BADGE_PRIORITY).toHaveLength(22);
    expect(Object.keys(BADGE_CONFIG)).toHaveLength(BADGE_PRIORITY.length);
    // MEH-2047: absence in BOTH structures, the same pair-check the products
    // removal above uses — a count alone would pass if something else were
    // added in the same commit that removed this.
    expect(BADGE_PRIORITY).not.toContain("low_carb");
    expect(Object.keys(BADGE_CONFIG)).not.toContain("low_carb");
    // Stronger than either count: the two arrays must describe the SAME set.
    expect([...BADGE_PRIORITY].sort()).toEqual(Object.keys(BADGE_CONFIG).sort());
  });
});

describe("allBadges", () => {
  it("returns [] for a producer with nothing earned", () => {
    expect(
      allBadges({
        verification_tier: null,
        is_recommended: false,
        days_since_created: 365,
        delivery_count: 0,
        has_delivery: false,
        products_count: 0,
        organic_certified: false,
        grass_fed: false,
        has_gluten_free_products: false,
        has_vegan_products: false,
        has_lactose_free_products: false,
        kosher: null,
      }),
    ).toEqual([]);
  });

  it("returns [] for null / undefined producer", () => {
    expect(allBadges(null)).toEqual([]);
    expect(allBadges(undefined)).toEqual([]);
  });

  it("verified — when verification_tier is 'verified'", () => {
    const badges = allBadges({ verification_tier: "verified" });
    expect(badges.map((b) => b.key)).toEqual(["verified"]);
  });

  it("recommended — when is_recommended is true", () => {
    const badges = allBadges({ is_recommended: true });
    expect(badges.map((b) => b.key)).toEqual(["recommended"]);
  });

  // MEH-2213: the license badge is REMOVED from every reader surface, so the
  // licence-number field earns nothing on its own and nothing in combination.
  // These cases replace the MEH-531/MEH-1162 suite that pinned the old chip:
  // they assert the ABSENCE the removal creates, which is what would go red if
  // the badge were ever reinstated. The field itself is untouched upstream.
  it("license — a verified business with a licence number earns NO license badge", () => {
    expect(
      allBadges({
        verification_tier: "verified",
        has_producer_license: true,
      }).map((b) => b.key),
    ).toEqual(["verified"]);
  });

  it("license — the licence-number field earns nothing at any verification tier", () => {
    for (const tier of ["verified", "declared", null, undefined]) {
      expect(
        allBadges({ verification_tier: tier, has_producer_license: true }).map(
          (b) => b.key,
        ),
      ).not.toContain("license");
    }
    expect(allBadges({ has_producer_license: true }).map((b) => b.key)).toEqual([]);
  });

  it("license — no BADGE_CONFIG entry and no priority slot remain", () => {
    expect(Object.keys(BADGE_CONFIG)).not.toContain("license");
    expect(BADGE_PRIORITY).not.toContain("license");
  });

  it("new — when days_since_created is <= 30", () => {
    expect(allBadges({ days_since_created: 0 }).map((b) => b.key)).toEqual(["new"]);
    expect(allBadges({ days_since_created: 30 }).map((b) => b.key)).toEqual(["new"]);
    expect(allBadges({ days_since_created: 31 }).map((b) => b.key)).toEqual([]);
  });

  // MEH-1259 (P0 legal — חוק תוצרת אורגנית 2005): the self-declared organic
  // badge is removed from all public surfaces; organic_certified drives NO badge.
  it("organic — never earns a badge even when organic_certified is true", () => {
    expect(allBadges({ organic_certified: true }).map((b) => b.key)).toEqual([]);
  });

  it("grass_fed — when grass_fed is true", () => {
    expect(allBadges({ grass_fed: true }).map((b) => b.key)).toEqual(["grass_fed"]);
  });

  // MEH-293/MEH-479: aggregated `has_X_products` is the canonical source.
  // Legacy producer.X columns were dropped in MEH-479; the guard tests below
  // confirm that even if a stale fixture sets producer.vegan=true (e.g. from
  // an out-of-date API mock), it does NOT trigger a dietary badge.
  it("gluten_free — when has_gluten_free_products is true", () => {
    expect(allBadges({ has_gluten_free_products: true }).map((b) => b.key)).toEqual(["gluten_free"]);
  });

  it("vegan — when has_vegan_products is true", () => {
    expect(allBadges({ has_vegan_products: true }).map((b) => b.key)).toEqual(["vegan"]);
  });

  // MEH-1438: vegetarian badge — driven by the aggregated has_vegetarian_products
  // (is_vegetarian OR is_vegan). Priority sits after gluten_free, before vegan.
  it("vegetarian — when has_vegetarian_products is true", () => {
    expect(allBadges({ has_vegetarian_products: true }).map((b) => b.key)).toEqual(["vegetarian"]);
  });

  it("vegetarian priority — sits between gluten_free and vegan", () => {
    expect(
      allBadges({
        has_gluten_free_products: true,
        has_vegetarian_products: true,
        has_vegan_products: true,
      }).map((b) => b.key),
    ).toEqual(["gluten_free", "vegetarian", "vegan"]);
  });

  it("lactose_free — when has_lactose_free_products is true", () => {
    expect(allBadges({ has_lactose_free_products: true }).map((b) => b.key)).toEqual(["lactose_free"]);
  });

  // MEH-479 guard tests — legacy producer.X keys must NOT earn a dietary
  // badge after the column drop. Pins the regression that motivated MEH-479's
  // single-source-of-truth refactor.
  it("MEH-479 guard — legacy producer.gluten_free alone does NOT trigger badge", () => {
    expect(allBadges({ gluten_free: true }).map((b) => b.key)).not.toContain("gluten_free");
  });

  it("MEH-479 guard — legacy producer.vegan alone does NOT trigger badge", () => {
    expect(allBadges({ vegan: true }).map((b) => b.key)).not.toContain("vegan");
  });

  it("MEH-479 guard — legacy producer.lactose_free alone does NOT trigger badge", () => {
    expect(allBadges({ lactose_free: true }).map((b) => b.key)).not.toContain("lactose_free");
  });

  it("dietary — all has_X_products false yields no dietary badge", () => {
    const keys = allBadges({
      has_vegan_products: false,
      has_gluten_free_products: false,
      has_lactose_free_products: false,
    }).map((b) => b.key);
    expect(keys).not.toContain("vegan");
    expect(keys).not.toContain("gluten_free");
    expect(keys).not.toContain("lactose_free");
  });

  // MEH-986 ch2: kosher badge is verified-gated (kashrut_verified_at), NOT the
  // free-text producer.kosher field (חוק איסור הונאה בכשרות — no unverified
  // kosher claim). Free-text kosher with no verification → NO badge.
  it("kosher — only when kashrut_verified_at is present (verified)", () => {
    expect(allBadges({ kashrut_verified_at: "2026-01-01T00:00:00Z" }).map((b) => b.key)).toEqual(["kosher"]);
    expect(allBadges({ kashrut_verified_at: null }).map((b) => b.key)).toEqual([]);
    // free-text kosher without verification must NOT earn the badge anymore
    expect(allBadges({ kosher: "חלבי" }).map((b) => b.key)).toEqual([]);
    expect(allBadges({ kosher: "כשר למהדרין" }).map((b) => b.key)).toEqual([]);
    expect(allBadges({ kosher: "" }).map((b) => b.key)).toEqual([]);
  });

  // MEH-1260: expiry enforcement — an expired certificate earns no badge;
  // legacy pre-expiry-era rows (NULL expires_at) stay valid.
  it("kosher — expiry enforced: valid / expired / legacy-null (MEH-1260)", () => {
    // valid: expires in the future → badge earned.
    expect(
      allBadges({
        kashrut_verified_at: "2026-01-01T00:00:00Z",
        kashrut_expires_at: "2099-01-01T00:00:00Z",
      }).map((b) => b.key),
    ).toEqual(["kosher"]);
    // expired: verified but past expires_at → NO badge.
    expect(
      allBadges({
        kashrut_verified_at: "2024-01-01T00:00:00Z",
        kashrut_expires_at: "2024-06-01T00:00:00Z",
      }).map((b) => b.key),
    ).toEqual([]);
    // legacy: verified with NULL expires_at → unchanged, badge earned.
    expect(
      allBadges({
        kashrut_verified_at: "2026-01-01T00:00:00Z",
        kashrut_expires_at: null,
      }).map((b) => b.key),
    ).toEqual(["kosher"]);
  });

  // MEH-2046: the badge reads the server-computed `delivers` — the result of
  // producer_listing._has_delivery_condition() — instead of the old
  // `has_delivery || delivery_count > 0` heuristic. These three replace the
  // two that asserted the heuristic's operands directly.
  it("delivery — via the server-computed delivers flag", () => {
    expect(allBadges({ delivers: true }).map((b) => b.key)).toEqual(["delivery"]);
  });

  it("delivery — the MEH-1836 nationwide case now earns the badge", () => {
    // A business that delivers everywhere holds ZERO delivery_areas rows under
    // the XOR data model, and the legacy column is not set. Both old operands
    // are therefore falsy while the business genuinely delivers — it passed the
    // ?has_delivery filter and rendered no delivery badge. That is the exact
    // divergence this ticket closes, so it is pinned here as a payload shape.
    expect(
      allBadges({ delivers: true, has_delivery: false, delivery_count: 0 }).map(
        (b) => b.key,
      ),
    ).toEqual(["delivery"]);
  });

  it("delivery — the legacy operands alone no longer earn it", () => {
    // The inverse pin. `has_delivery` is a column no backend delivery predicate
    // consults, and `delivery_count` counts delivery_areas rows — neither is
    // the filter's answer, so neither may light the badge on its own. Without
    // this, quietly restoring either as a fallback would go unnoticed and
    // reintroduce the drift.
    expect(allBadges({ delivery_count: 3 }).map((b) => b.key)).toEqual([]);
    expect(allBadges({ has_delivery: true }).map((b) => b.key)).toEqual([]);
    expect(
      allBadges({ has_delivery: true, delivery_count: 9 }).map((b) => b.key),
    ).toEqual([]);
  });

  // MEH-1841 — specific supersedes generic. ProducerCard renders its own
  // "משלוחים בלבד" pill for a delivery-only business; the generic "משלוח"
  // badge alongside it was a second chip for the same fact. Suppression lives
  // in lib/badges.js so every consumer (card top-2, `+N` overflow popover,
  // badgeCount) agrees.
  describe("delivery — delivery-only suppression (MEH-1841)", () => {
    const deliveryOnly = {
      has_physical_location: false,
      offers_delivery: true,
      // MEH-2046: `delivers` is what earns the badge now, so the suppression
      // below is only meaningful against a payload that would otherwise earn
      // it. The legacy operands are kept alongside to prove they are inert:
      // with suppression lifted it is `delivers` doing the work, not these.
      delivers: true,
      has_delivery: true,
      delivery_count: 4,
    };

    it("delivery-only producer earns NO generic delivery badge", () => {
      expect(allBadges(deliveryOnly).map((b) => b.key)).not.toContain("delivery");
      expect(allBadges(deliveryOnly)).toEqual([]);
    });

    it("suppression holds for a nationwide delivery-only business", () => {
      // MEH-2046: the old form of this case set `delivery_count: 4`, which a
      // nationwide business never has. Expressed through `delivers`, the
      // suppression now covers the shape that previously slipped past the
      // badge entirely.
      expect(
        allBadges({
          has_physical_location: false,
          offers_delivery: true,
          delivers: true,
          delivery_count: 0,
        }).map((b) => b.key),
      ).toEqual([]);
    });

    it("physical + delivery business KEEPS the generic delivery badge", () => {
      expect(
        allBadges({
          has_physical_location: true,
          offers_delivery: true,
          delivers: true,
        }).map((b) => b.key),
      ).toContain("delivery");
    });

    it("a payload without has_physical_location keeps the badge", () => {
      // Backend defaults has_physical_location to True (schemas/schemas.py:1772);
      // only an explicit `false` suppresses. A partial payload must not silently
      // lose its delivery indication.
      expect(allBadges({ delivers: true }).map((b) => b.key)).toContain(
        "delivery",
      );
      expect(
        allBadges({ has_physical_location: null, delivers: true }).map(
          (b) => b.key,
        ),
      ).toContain("delivery");
    });

    it("keeps the badge when the pill would NOT render (no offers_delivery)", () => {
      // ProducerCard's pill needs BOTH fields. This combination is rejected by
      // the owner form and the backend model, but a legacy row in this state
      // must not end up with zero delivery indication.
      expect(
        allBadges({
          has_physical_location: false,
          offers_delivery: false,
          delivers: true,
        }).map((b) => b.key),
      ).toContain("delivery");
    });

    it("badgeCount and topBadges agree with the suppression", () => {
      // The `+N` overflow indicator on ProducerCard is driven by badgeCount,
      // so a stale count would re-surface the badge in the popover.
      // MEH-1846: the second earned badge was "products" until it was removed;
      // "new" replaces it so this still asserts a MULTI-badge producer (a
      // single-badge fixture could not detect a stale count at all).
      // MEH-4222: "new" left the card, so "recommended" is the second badge.
      const p = {
        ...deliveryOnly,
        verification_tier: "verified",
        is_recommended: true,
      };
      expect(badgeCount(p)).toBe(2);
      expect(topBadges(p, 5).map((b) => b.key)).toEqual(["verified", "recommended"]);
    });
  });

  // MEH-1846: replaces the old "products — when products_count >= 3" case.
  // Asserting the BEHAVIOUR (no badge at any count) rather than the absence of
  // a line of code: a reintroduced badge fails this whatever it is keyed on.
  it("products_count earns NO badge at any value (MEH-1846)", () => {
    for (const products_count of [0, 2, 3, 10, 999]) {
      expect(allBadges({ products_count }).map((b) => b.key)).toEqual([]);
    }
  });

  it("returns badges in priority order regardless of field order", () => {
    const badges = allBadges({
      products_count: 10,
      delivers: true,
      kashrut_verified_at: "2026-01-01T00:00:00Z",
      grass_fed: true,
      has_gluten_free_products: true,
      has_vegan_products: true,
      has_lactose_free_products: true,
      organic_certified: true,
      days_since_created: 5,
      has_producer_license: true,
      is_recommended: true,
      verification_tier: "verified",
    });
    // MEH-1259: organic_certified is set but earns no badge — absent from order.
    // MEH-1492: license now precedes recommended.
    expect(badges.map((b) => b.key)).toEqual([
      "verified",
      "recommended",
      "new",
      "grass_fed",
      "gluten_free",
      "vegan",
      "lactose_free",
      "kosher",
      "delivery",
    ]);
  });

  it("each returned badge carries label + tooltip", () => {
    const [badge] = allBadges({ verification_tier: "verified" }).map(heBadgeCopy);
    expect(badge.label).toBe("מאומת");
    expect(badge.tooltip).toMatch(/מסמך רישוי/);
  });
});

describe("topBadges", () => {
  const producer = {
    verification_tier: "verified",
    is_recommended: true,
    days_since_created: 10,
    delivers: true,
    products_count: 5,
  };

  it("truncates to the priority-top N", () => {
    expect(topBadges(producer, 2).map((b) => b.key)).toEqual([
      "verified",
      "recommended",
    ]);
  });

  it("defaults limit to 2", () => {
    expect(topBadges(producer).map((b) => b.key)).toEqual([
      "verified",
      "recommended",
    ]);
  });

  it("returns all when limit exceeds earned count", () => {
    expect(topBadges({ verification_tier: "verified" }, 5).map((b) => b.key)).toEqual([
      "verified",
    ]);
  });

  it("returns [] when limit is 0 or negative", () => {
    expect(topBadges(producer, 0)).toEqual([]);
    expect(topBadges(producer, -3)).toEqual([]);
  });

  it("picks grass_fed over delivery when both earned and limit=2 with verified", () => {
    // MEH-1259: was organic (now removed) — grass_fed is the next quality badge.
    // verified (priority 0) + grass_fed win over delivery (lower priority).
    const p = {
      verification_tier: "verified",
      grass_fed: true,
      delivers: true,
    };
    expect(topBadges(p, 2).map((b) => b.key)).toEqual(["verified", "grass_fed"]);
  });

  // MEH-2213: license left the priority list, so "recommended" now follows
  // "verified" directly and a licence number moves nothing. Kept as a priority
  // test (rather than deleted) because the ordering around the removed slot is
  // exactly what a reinstatement would disturb.
  it("license — its removal leaves verified > recommended > new intact", () => {
    const p = {
      verification_tier: "verified",
      is_recommended: true,
      has_producer_license: true,
      days_since_created: 5,
    };
    // MEH-4222: the card set leaves «חדש» out; the full set keeps it.
    expect(allBadges(p).map((b) => b.key)).toEqual([
      "verified",
      "recommended",
      "new",
    ]);
    expect(topBadges(p, 4).map((b) => b.key)).toEqual(["verified", "recommended"]);
    expect(topBadges(p, 2).map((b) => b.key)).toEqual(["verified", "recommended"]);
  });
});

// MEH-1439: dietary badges light on has_X_products (ANY marked product, MEH-479),
// so the tooltip must not claim the WHOLE catalog. The old copy over-claimed
// ("כל המוצרים טבעוניים", "המוצרים מתאימים...") — same over-claim risk family as
// MEH-1259 organic. New copy = "לבית העסק יש מוצרים ... מסומנים בקטלוג".
describe("dietary badge tooltips — any-product semantics (MEH-1439)", () => {
  it("vegan tooltip states any-product semantics, not 'all products'", () => {
    // MEH-1508 (Sapir 09/11): + the milk/egg allergy sentence.
    expect(heBadgeCopy(BADGE_CONFIG.vegan).tooltip).toBe(
      "יש מוצרים טבעוניים מסומנים בקטלוג. אם יש אלרגיה לחלב או לביצים, כדאי לשאול את בית העסק.",
    );
    expect(heBadgeCopy(BADGE_CONFIG.vegan).tooltip).not.toMatch(/כל המוצרים/);
  });

  it("gluten_free tooltip states any-product semantics", () => {
    expect(heBadgeCopy(BADGE_CONFIG.gluten_free).tooltip).toBe(
      "לבית העסק יש מוצרים ללא גלוטן מסומנים בקטלוג.",
    );
    expect(heBadgeCopy(BADGE_CONFIG.gluten_free).tooltip).not.toMatch(/צליאק/);
  });

  it("lactose_free tooltip states any-product semantics", () => {
    expect(heBadgeCopy(BADGE_CONFIG.lactose_free).tooltip).toBe(
      "לבית העסק יש מוצרים ללא לקטוז מסומנים בקטלוג.",
    );
  });

  // MEH-1438: vegetarian tooltip mirrors the same any-product wording.
  it("vegetarian tooltip states any-product semantics", () => {
    expect(heBadgeCopy(BADGE_CONFIG.vegetarian).tooltip).toBe(
      "לבית העסק יש מוצרים צמחוניים מסומנים בקטלוג.",
    );
  });
});

describe("badgeCount", () => {
  it("counts all earned badges", () => {
    // MEH-1846: was 5 with the products badge; products_count is left on the
    // fixture on purpose, so this also asserts it contributes nothing.
    expect(
      badgeCount({
        verification_tier: "verified",
        is_recommended: true,
        days_since_created: 5,
        delivers: true,
        products_count: 7,
      }),
      // MEH-4222: the card count leaves «חדש» and «משלוח» out (4 → 2).
    ).toBe(2);
  });

  it("MEH-4222: the card leaves «חדש» and «משלוח» out, the full set keeps them", () => {
    const p = { verification_tier: "verified", days_since_created: 5, delivers: true, delivery_count: 1 };
    const full = allBadges(p).map((b) => b.key);
    expect(full).toEqual(expect.arrayContaining(["new", "delivery"]));
    expect(cardBadges(p).map((b) => b.key)).toEqual(["verified"]);
    expect(CARD_HIDDEN_BADGES).toEqual(["new", "delivery"]);
  });

  it("a list whose title already says a badge leaves it off its cards; the other badges move up (27/12/2026)", () => {
    const p = { verification_tier: "verified", vegan: true, vegan_count: 2, in_season: "oil" };
    const all = cardBadges(p).map((b) => b.key);
    const stated = SEASON_BADGES;
    const left = cardBadges(p, undefined, stated).map((b) => b.key);
    expect(left).toEqual(all.filter((k) => !stated.includes(k)));
    expect(badgeCount(p, undefined, stated)).toBe(left.length);
    expect(topBadges(p, 2, undefined, stated).map((b) => b.key)).toEqual(left.slice(0, 2));
    // Every season badge there is, so a new one is not forgotten.
    expect([...stated].sort()).toEqual(Object.keys(BADGE_CONFIG).filter((k) => k.startsWith("in_season")).sort());
  });

  it("counts the new Phase B badges (organic no longer counts — MEH-1259)", () => {
    // organic_certified is set but earns no badge post-MEH-1259, so only
    // grass_fed + kosher count.
    expect(
      badgeCount({
        organic_certified: true,
        grass_fed: true,
        kashrut_verified_at: "2026-01-01T00:00:00Z",
      }),
    ).toBe(2);
  });

  it("counts the dietary label badges", () => {
    expect(
      badgeCount({
        has_gluten_free_products: true,
        has_vegan_products: true,
        has_lactose_free_products: true,
      }),
    ).toBe(3);
  });
});

// MEH-2693 «עסק של מילואימניקים» — owner-declared. MEH-4339 (Sapir 06/12)
// moved it from last to right after the admin/editorial badges, so a narrow
// card (one pill fits at 390) shows it instead of hiding it in «+N».
describe("reservist_owned badge (MEH-2693 · MEH-4339)", () => {
  it("lights only on reservist_owned === true", () => {
    expect(allBadges({ reservist_owned: true }).map((b) => b.key)).toEqual(["reservist_owned"]);
    expect(allBadges({ reservist_owned: false }).map((b) => b.key)).toEqual([]);
    expect(allBadges({}).map((b) => b.key)).toEqual([]);
  });

  it("comes right after verified and recommended", () => {
    expect(BADGE_PRIORITY.indexOf("reservist_owned")).toBe(BADGE_PRIORITY.indexOf("recommended") + 1);
  });

  it("leads a card's badges ahead of the self-declared and product ones", () => {
    const p = { grass_fed: true, has_gluten_free_products: true, reservist_owned: true };
    expect(topBadges(p, 1).map((b) => b.key)).toEqual(["reservist_owned"]);
    expect(topBadges(p, 2).map((b) => b.key)).toEqual(["reservist_owned", "grass_fed"]);
  });

  it("still follows the verified seal", () => {
    const p = { verification_tier: "verified", vegetarian_scope: "all", reservist_owned: true };
    expect(topBadges(p, 2).map((b) => b.key)).toEqual(["verified", "reservist_owned"]);
  });

  it("carries the approved copy and self-declared metadata", () => {
    const c = heBadgeCopy(BADGE_CONFIG.reservist_owned);
    expect(c.label).toBe("עסק של מילואימניקים");
    expect(c.tooltip).toBe("לפי הצהרת בית העסק, אחד הבעלים משרת במילואים.");
    expect(c.scope).toBe("business");
    expect(c.evidence).toBe("self-declared");
  });
});

describe("rescue_saving badge «מצילים מזון» (MEH-2716)", () => {
  it("lights only on rescued_recently === true — the server's answer, nothing else", () => {
    expect(allBadges({ rescued_recently: true }).map((b) => b.key)).toEqual(["rescue_saving"]);
    expect(allBadges({ rescued_recently: false }).map((b) => b.key)).toEqual([]);
    expect(allBadges({}).map((b) => b.key)).toEqual([]);
  });

  it("is a system badge, never a declaration", () => {
    expect(BADGE_CONFIG.rescue_saving.evidence).toBe("system");
    expect(BADGE_CONFIG.rescue_saving.scope).toBe("business");
  });

  it("never displaces a product fact a card already shows (max 2)", () => {
    const p = { grass_fed: true, has_gluten_free_products: true, rescued_recently: true };
    expect(topBadges(p, 2).map((b) => b.key)).toEqual(["grass_fed", "gluten_free"]);
    expect(allBadges(p).map((b) => b.key)).toContain("rescue_saving");
  });
});

// MEH-4159: certificate badges come from the server's live list only, and
// «בעונה» from the category slug the server says is in season.
describe("certificate and season badges (MEH-4159)", () => {
  const keys = (p) => allBadges(p).map((b) => b.key);
  it("a live certificate code earns its badge; an absent one does not", () => {
    expect(keys({ cert_badges: ["organic-certified"] })).toContain("cert_organic");
    expect(keys({ cert_badges: [] })).not.toContain("cert_organic");
    expect(keys({})).not.toContain("cert_olive_oil_lab");
    expect(keys({ cert_badges: ["olive-oil-board"] })).toEqual(["cert_olive_oil_board"]);
  });
  it("in_season follows the slug", () => {
    expect(keys({ in_season: "oil" })).toEqual(["in_season_oil"]);
    expect(keys({ in_season: "honey" })).toEqual(["in_season_honey"]);
    expect(keys({ in_season: "fruit" })).toEqual(["in_season_fruit"]);
    expect(keys({ in_season: "veg" })).toEqual(["in_season_veg"]);
    expect(keys({ in_season: null })).toEqual([]);
  });
});
