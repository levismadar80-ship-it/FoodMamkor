/**
 * MEH-4503 — the owner dashboard walked by the ten business types of
 * docs/business-types.md, as a test that runs on every PR (vitest leg).
 *
 * Each persona is a business of that type with everything filled in that her
 * kind of business CAN fill in. The walkthrough of 09/12 found screens that
 * asked an owner for something her business does not have (visitor hours from
 * a delivery-only producer, «העלאת תפריט» from a workshop host whose checklist
 * already said ✓). So the questions here are:
 *
 *   1. Complete persona → the completeness card asks for nothing.
 *   2. Complete persona → the submit gate asks for nothing.
 *   3. Complete persona → «מה ממתין לטיפול» shows no row.
 *   4. The home and the submit gate agree on «no offering yet»: with every
 *      product removed, the «menu» row shows exactly when the gate says
 *      `product` is missing (for an organizer: neither, she sells nothing).
 *
 * Real modules throughout (producer-completeness, submission-gate,
 * OwnerAttentionCard with the real he.json). Shown failing: with the
 * MEH-4467 fixes reverted, T6 fails (1) on `hours` and T8 fails (3) and (4)
 * on `menu` (PR body).
 *
 * A new type in docs/business-types.md gets a persona here in the same PR;
 * the first test fails until it does. Not modeled: what the public page shows
 * (hidden address T4/T5, badges); this suite is the owner's dashboard only.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { producerCompleteness } from "@/lib/producer-completeness";
import { submissionMissingItems, isOrganizer, hasWorkshops } from "@/lib/submission-gate";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));

import OwnerAttentionCard from "@/components/producer/OwnerAttentionCard";

// What every real business has once she finished signing up.
const BASE = {
  status: "approved",
  kind: "producer",
  phone: "050-1234567",
  phone_verified: true,
  owner_email_verified: true,
  images: [{ url: "https://res.cloudinary.com/x/image/upload/a.jpg" }],
  short_description: "תיאור קצר של בית העסק",
  description: "סיפור בית העסק, כמה משפטים אמיתיים.",
  owner_experiences_count: 0,
};
const loc = (extra) => ({ id: 1, kind: "branch", is_primary: true, lat: 32.1, lng: 34.9, ...extra });
const product = (name) => ({ id: name.length, name });

/** One persona per row of «עשרת הסוגים», values from that row. */
const PERSONAS = {
  T1_farm: {
    ...BASE, city: "עמק חפר", categories: [{ id: 1, name: "ירקות ופירות" }],
    has_physical_location: true, by_arrangement: true, locations: [loc()],
    products: [product("עגבניות"), product("סל שבועי")],
  },
  T2_eggs: {
    ...BASE, city: "בני ציון", categories: [{ id: 2, name: "ביצים" }],
    has_physical_location: true, locations: [loc({ opening_hours: "א-ו 07:00-13:00" })],
    products: [product("ביצים, תבנית 30")],
  },
  T3_bakery: {
    ...BASE, city: "חיפה", categories: [{ id: 3, name: "לחמים ואפייה" }],
    has_physical_location: true, locations: [loc({ opening_hours: "ג,ה,ו 07:00-13:00" })],
    products: [product("כיכר מחמצת")],
  },
  T4_cakes: {
    ...BASE, city: "רעננה", categories: [{ id: 4, name: "עוגות" }],
    has_physical_location: true, by_arrangement: true, locations: [loc()],
    products: [product("עוגת יום הולדת")],
  },
  T5_home_kitchen: {
    ...BASE, city: "מודיעין", categories: [{ id: 5, name: "אוכל מוכן" }],
    has_physical_location: true, by_arrangement: true, locations: [loc()],
    products: [product("מגש מג׳דרה")],
  },
  T6_shelf: {
    ...BASE, city: "כפר כנא", categories: [{ id: 6, name: "שמן זית" }],
    has_physical_location: false, offers_delivery: true, delivery_nationwide: true, locations: [],
    products: [product("שמן זית 750 מ״ל")],
  },
  T7_deli: {
    ...BASE, city: "תל אביב-יפו", categories: [{ id: 7, name: "מעדנייה" }],
    has_physical_location: true, locations: [loc({ opening_hours: "א-ה 09:00-20:00" })],
    products: [product("גבינת עיזים"), product("דבש")],
  },
  T8_workshops: {
    ...BASE, city: "ירושלים", categories: [{ id: 8, name: "סדנאות" }],
    has_physical_location: true, by_arrangement: true, locations: [loc()],
    products: [], owner_experiences_count: 2,
  },
  T9_market_stand: {
    ...BASE, city: "פרדס חנה-כרכור", categories: [{ id: 1, name: "ירקות ופירות" }],
    has_physical_location: true, locations: [loc({ kind: "market", opening_hours: "ו 08:00-14:00" })],
    products: [product("ירקות לק״ג")],
  },
  T10_organizer: {
    ...BASE, kind: "organizer", city: "רמת השרון", categories: [],
    has_physical_location: true, locations: [loc()],
    products: [], upcoming_events_count: 1,
  },
};

/** The attention payload the backend sends for a quiet day. */
const attentionFor = (p) => ({
  unreplied_reviews: 0, new_signups: [], funded_group_buys: 0,
  products: (p.products || []).length,
});

const attentionKeys = (p) => {
  const { container } = render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OwnerAttentionCard
        attention={attentionFor(p)}
        isOrganizer={isOrganizer(p)}
        hasWorkshops={hasWorkshops(p)} // the same predicate dashboard/page.js passes
      />
    </NextIntlClientProvider>,
  );
  return [...container.querySelectorAll("[data-testid^='owner-attention-']")]
    .map((el) => el.getAttribute("data-testid").replace("owner-attention-", ""));
};

const cases = Object.entries(PERSONAS);

describe("owner dashboard, walked by the ten business types (MEH-4503)", () => {
  // Reads the doc as text: nothing runs a markdown table, and this is what
  // makes a new type there red here until it has a persona.
  it("has one persona per type in docs/business-types.md, in its order", () => {
    const doc = readFileSync(join(__dirname, "../../docs/business-types.md"), "utf8");
    const ids = [...doc.matchAll(/^\| (T\d+) \|/gm)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(10);
    expect(cases.map(([name]) => name.split("_")[0])).toEqual(ids);
  });

  // An organizer has no completeness card (the dashboard gates it on kind);
  // her gate is the organizer one, checked in the block below.
  describe.each(cases.filter(([, p]) => !isOrganizer(p)))("%s: completeness", (_name, p) => {
    it("the completeness card asks for nothing", () => {
      expect(producerCompleteness(p).missing).toEqual([]);
    });
  });

  describe.each(cases)("%s, everything her business has is filled in", (name, p) => {

    it("the submit gate asks for nothing", () => {
      expect(submissionMissingItems(p)).toEqual([]);
    });

    it("«מה ממתין לטיפול» shows no row", () => {
      expect(attentionKeys(p)).toEqual([]);
    });
  });

  describe.each(cases)("%s with every product removed", (name, p) => {
    it("the home asks for a menu exactly when the submit gate says the offering is missing", () => {
      const bare = { ...p, products: [] };
      const gateSaysMissing = submissionMissingItems(bare).includes("product");
      const homeAsks = attentionKeys(bare).includes("menu");
      expect({ name, homeAsks }).toEqual({ name, homeAsks: gateSaysMissing });
    });
  });

  // The pair above can agree by both being silent; these pin that each side
  // still speaks for a business that really has no offering.
  it("a bakery with no products is asked for a menu, by the home and by the gate", () => {
    const bare = { ...PERSONAS.T3_bakery, products: [] };
    expect(attentionKeys(bare)).toEqual(["menu"]);
    expect(submissionMissingItems(bare)).toEqual(["product"]);
  });

  it("a workshop host whose workshops were all removed is asked again", () => {
    const bare = { ...PERSONAS.T8_workshops, owner_experiences_count: 0 };
    expect(attentionKeys(bare)).toEqual(["menu"]);
    expect(submissionMissingItems(bare)).toEqual(["product"]);
  });

  it("an organizer with no upcoming event is still stopped by her gate", () => {
    const bare = { ...PERSONAS.T10_organizer, upcoming_events_count: 0 };
    expect(submissionMissingItems(bare)).toEqual(["upcoming_event"]);
    expect(attentionKeys(bare)).toEqual([]);
  });

  it("a shop with a place and no hours is still asked for hours", () => {
    const noHours = { ...PERSONAS.T3_bakery, locations: [loc()] };
    expect(producerCompleteness(noHours).missing).toEqual(["hours"]);
  });
});
