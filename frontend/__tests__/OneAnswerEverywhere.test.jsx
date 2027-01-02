// MEH-4821 (Sapir 01/01/2027): every place that states a fact gives one answer.
// Four places kept an old answer after a rule was added (a sale, a date marked
// closed, an opening day): each computed it from the raw field, and no test
// asked two of them the same question. tests/test_one_answer_everywhere.py asks
// the server's places with the same files. The text pages it answers for:
// agent-md/[...path] (buildBusinessMd), schema-feed.jsonl (buildJsonLd).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AllergenSection from "@/components/offer-detail/AllergenSection";
import ProductFacts from "@/components/public/ProductFacts";
import ProductPrice from "@/components/ProductPrice";
import { buildBusinessMd } from "@/lib/agent-twins";
import { visitsByArrangement } from "@/lib/availability";
import { factsToConfirm } from "@/lib/business-twin-facts";
import { extraOpenAt } from "@/lib/extra-hours";
import { openNowChipVisible } from "@/lib/producer-filters";
import { buildEventJsonLd, buildJsonLd } from "@/lib/seo";
import { priceLabel } from "@/lib/share-post";
import { storeOpenStatus } from "@/lib/store-open-status";
import { renderHe } from "./helpers/render-with-he";
import { businessCases, priceCases, productOfCase } from "./helpers/shared-cases";

const NOW = new Date("2026-12-30T10:00:00Z"); // 12:00 in Israel
const BASE = { id: "b1", slug: "farm", name: "משק", city: "אומץ", categories: [], availability_state: "accepting_orders", has_physical_location: true };
const HUNDRED_GRAMS_IN_KILO = 10;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** The first amount in a price text, in agorot; null when it names none. */
const firstAmount = (text) => {
  const found = text.match(/\d[\d,.]*/);
  return found ? Math.round(Number(found[0].replaceAll(",", "")) * 100) : null;
};

/** The lowest price Google is given, over the offers that can be bought. */
function offeredToGoogle(product) {
  const offers = [];
  JSON.stringify(buildJsonLd({ ...BASE, products: [product] }), (_key, value) => {
    if (value?.["@type"] === "Offer" && value.itemOffered?.["@type"] === "Product") offers.push(value);
    return value;
  });
  const inStock = offers.filter((offer) => !String(offer.availability).endsWith("OutOfStock"));
  const prices = (inStock.length ? inStock : offers)
    .map((offer) => offer.priceSpecification?.minPrice)
    .filter((price) => price !== undefined)
    .map((price) => Math.round(Number(price) * 100));
  return prices.length ? Math.min(...prices) : null;
}

const PRICE_PLACES = {
  "the product row": (product) => firstAmount(renderHe(<ProductPrice product={product} />).container.textContent),
  "the share post": (product) => firstAmount(priceLabel(product, "")),
  "the text page for AI agents": (product) => firstAmount(buildBusinessMd({ ...BASE, products: [product] }, "he", NOW).split("מוצר: ")[1].split(" · ")[0]),
  "the owner's check screen": (product) => firstAmount(factsToConfirm({ ...BASE, products: [product] }, "he", NOW).flatMap((group) => group.lines).find((line) => line.startsWith("מוצר: ")) ?? ""),
  "Google's structured data": offeredToGoogle,
};

/** What is shown: the cases are written for the kilo, and a price of zero is shown, though never compared. */
function shownPrice({ price_min, price_unit, want }) {
  if (price_min === 0) return 0;
  return want === null || price_unit !== "100g" ? want : want / HUNDRED_GRAMS_IN_KILO;
}

describe.each(Object.entries(PRICE_PLACES))("the price in %s", (_place, priceIn) => {
  it.each(priceCases.map((c) => [c.name, c]))("%s", (_name, row) => {
    expect(priceIn(productOfCase(row))).toBe(shownPrice(row));
  });
});

describe("what more units of a product cost", () => {
  const bread = { id: "p1", name: "מוצר", price_min: 40, price_max: null, variants: [] };
  const places = {
    "the product row": (product) => renderHe(<ProductPrice product={product} />).container.textContent,
    "the text page for AI agents": (product) => buildBusinessMd({ ...BASE, products: [product] }, "he", NOW),
    "the owner's check screen": (product) => factsToConfirm({ ...BASE, products: [product] }, "he", NOW).flatMap((group) => group.lines).join("\n"),
  };
  it.each(Object.entries(places))("is in %s", (_place, says) => {
    expect(says({ ...bread, multi_buy: { qty: 3, price_agorot: 10_000 } })).toMatch(/3 ב-100/);
    const steps = says({ ...bread, qty_discounts: [{ min_qty: 2, percent: 5 }, { min_qty: 10, percent: 15 }] });
    expect(steps).toContain("5% הנחה על שתי יחידות ומעלה");
    expect(steps).toContain("15% הנחה על 10 יחידות ומעלה");
    expect(says(bread)).not.toMatch(/הנחה|3 ב-/);
  });
});

const day = (ahead) => new Date(NOW.getTime() + ahead * 86_400_000).toISOString().slice(0, 10);
const FRIDGE = { kind: "self_service", always_open: true, hours: null };
const OPEN = [{ open: "08:00", close: "20:00" }];
const EVERY_DAY = Object.fromEntries(
  ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((key) => [key, OPEN]),
);
const businessOf = (row) => ({
  ...BASE,
  opening_hours: "א'-ש' 08:00-20:00",
  order_window: EVERY_DAY,
  special_hours: Object.fromEntries([
    ...(row.closed_in_days ?? []).map((ahead) => [day(ahead), { ranges: [] }]),
    ...(row.as_usual_no_orders_in_days ?? []).map((ahead) => [day(ahead), { ranges: [], as_usual: true }]),
  ]),
  opening_date: row.opening_in_days === undefined ? null : day(row.opening_in_days),
  availability_state: row.vacation_until_in_days === undefined ? "accepting_orders" : "on_vacation",
  vacation_until: row.vacation_until_in_days === undefined ? null : day(row.vacation_until_in_days),
  by_arrangement: Boolean(row.by_arrangement),
  extra_hours: [FRIDGE],
});
/** As Google reads the hours: none stated is not open, and a dated 00:00-00:00 is a closed day. */
function openTodayForGoogle(business) {
  const specs = [];
  JSON.stringify(buildJsonLd(business), (key, value) => {
    if (key === "openingHoursSpecification") specs.push(...value);
    return value;
  });
  const shut = specs.some((spec) => spec.opens === spec.closes && spec.validFrom <= day(0) && day(0) <= spec.validThrough);
  return specs.length > 0 && !shut;
}
const enough = (business) => Array.from({ length: 20 }, () => business);

describe.each(businessCases.map((c) => [c.name, c]))("a business now: %s", (_name, row) => {
  it("the line in the map window claims «פתוח» only when a visitor can walk in", () => {
    const kind = storeOpenStatus(businessOf(row), NOW)?.kind;
    expect(kind === "open" || kind === "closing_soon").toBe(row.shop_open);
  });

  it("a fridge open at all hours is open unless the whole business is shut", () => {
    expect(extraOpenAt(businessOf(row), NOW)(FRIDGE)).toBe(row.service_open);
  });

  if (row.after_closing_opens_in_days) {
    it("after closing, the map names the next day it opens", () => {
      const ahead = row.after_closing_opens_in_days;
      const next = storeOpenStatus(businessOf(row), new Date("2026-12-30T19:00:00Z"));
      const when = ahead === 1 ? { when: "tomorrow" } : { when: "day", dayKey: ["wed", "thu", "fri"][ahead] };
      expect(next).toEqual({ kind: "closed", time: "08:00", ...when });
    });
  }

  it("Google is told it is open today only when a visitor can walk in", () => {
    expect(openTodayForGoogle(businessOf(row))).toBe(row.shop_open);
  });

  it("only a visit that is arranged first says so", () => {
    expect(visitsByArrangement(businessOf(row))).toBe(Boolean(row.by_arrangement));
  });

  // A business on vacation never reaches the catalog the chip reads.
  if (row.vacation_until_in_days === undefined) {
    it("the «מקבלים הזמנות עכשיו» chip counts it only while it takes orders", () => {
      expect(openNowChipVisible({ producers: enough(businessOf(row)), catalogFullyLoaded: true, now: NOW })).toBe(row.orders_open);
    });
  }
});

describe.each([
  ["with no sizes", []],
  ["with one size", [{ price: 100, in_stock: false }]],
  ["with two sizes", [{ price: 100, in_stock: false }, { price: 120, in_stock: false }]],
])("a product that is out of stock, %s", (_name, sizes) => {
  const product = { ...productOfCase({ price_min: 100, sizes }), sold_out: true };

  it("is «אזל» on the text page for AI agents", () => {
    expect(buildBusinessMd({ ...BASE, products: [product] }, "he", NOW)).toContain("אזל");
  });

  it("is out of stock for Google", () => {
    expect(JSON.stringify(buildJsonLd({ ...BASE, products: [product] }))).toContain("https://schema.org/OutOfStock");
  });
});

describe("an event with places left", () => {
  const event = { id: "e1", title: "סדנת לחם", is_active: true, max_participants: 10, spots_left: 4, price: 50 };

  it.each([
    ["tomorrow", 1, true],
    ["today", 0, true],
    ["yesterday", -1, false],
  ])("%s", (_name, ahead, onOffer) => {
    const said = [];
    JSON.stringify(buildEventJsonLd({ ...event, event_date: day(ahead) }), (key, value) => {
      if (key === "availability") said.push(value);
      return value;
    });
    expect(said).toEqual(onOffer ? ["https://schema.org/InStock"] : []);
  });
});

// A single rescue item said «מכיל» and left out «עלול להכיל» (MEH-4821).
const ALLERGEN_PLACES = {
  "the product sheet": (product) => renderHe(<ProductFacts product={product} />).container.textContent,
  "an offer's page": (product) => renderHe(<AllergenSection declared={product} headingId="h" askAtPickup />).container.textContent,
  "the text page for AI agents": (product) => buildBusinessMd({ ...BASE, products: [product] }, "he", NOW),
};

describe.each(Object.entries(ALLERGEN_PLACES))("the allergens of a product in %s", (_place, textOf) => {
  const PRODUCT = { id: "p1", name: "לחם", price_min: 20, price_max: 20, in_stock: true };
  const UNDECLARED = "לא ציין אלרגנים";

  it("says what it contains and what it may contain, in the owner's words", () => {
    const text = textOf({ ...PRODUCT, allergens: ["gluten"], gluten_detail: "כוסמין", may_contain: ["peanuts"] });
    expect(text).toContain("מכיל: גלוטן (כוסמין)");
    expect(text).toContain("עלול להכיל: בוטנים");
  });
  it("says what it may contain when it contains none, and never that nothing was declared", () => {
    const text = textOf({ ...PRODUCT, allergens: null, may_contain: ["peanuts"] });
    expect(text).toContain("עלול להכיל: בוטנים");
    expect(text).not.toContain(UNDECLARED);
  });
  it("says there are none only when the business said so", () => {
    expect(textOf({ ...PRODUCT, no_allergens: true })).toContain("אין במוצר אף אחד");
    expect(textOf(PRODUCT)).not.toContain("אין במוצר אף אחד");
  });
});
