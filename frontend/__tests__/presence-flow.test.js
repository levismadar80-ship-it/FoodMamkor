// MEH-4407 (Sapir 23/12): the opening question fits every business: what it
// marks, and which questions it makes unnecessary.
import { describe, it, expect } from "vitest";
import { firstUnanswered, settledAnswers, stepFrom, stepPosition, suggestFromPlaces, togglePlace } from "@/lib/presence-flow";
import { suggestFromRows } from "@/lib/presence-prefill";
import { QUESTIONS } from "@/lib/presence-check";

const index = (id) => QUESTIONS.findIndex((q) => q.id === id);

describe("the opening question", () => {
  it("«not online yet» and any other place exclude each other", () => {
    expect(togglePlace(["social", "maps"], "none")).toEqual(["none"]);
    expect(togglePlace(["none"], "social")).toEqual(["social"]);
    expect(togglePlace(["social", "maps"], "social")).toEqual(["maps"]);
  });

  it.each([
    [[], {}],
    [["site", "maps"], { website: "yes" }],
    [["social", "whatsapp"], { website: "social_only", ordering: "whatsapp" }],
    [["whatsapp", "ordering", "maps"], { ordering: "online" }],
    [["none"], { website: "no", maps: "no", details: "one_place", products: "no", faq: "no" }],
  ])("%j marks %j", (places, marked) => {
    expect(suggestFromPlaces(places)).toEqual(marked);
  });

  it("every mark is a real answer of its question", () => {
    for (const places of [["site"], ["social"], ["whatsapp"], ["ordering"], ["none"]]) {
      for (const [id, value] of Object.entries(suggestFromPlaces(places))) {
        expect(QUESTIONS[index(id)].answers.map((a) => a.id)).toContain(value);
      }
    }
  });
});

describe("skipped questions", () => {
  const none = { places: [], suggested: {} };

  it("nothing picked asks all thirteen", () => {
    expect(settledAnswers(none, {})).toEqual({});
    expect(stepPosition(12, {})).toEqual({ current: 13, total: 13 });
  });

  it("no Google profile: the photos there are not asked, forward or back", () => {
    const settled = settledAnswers(none, { maps: "no" });
    expect(settled).toEqual({ photos: "no_profile" });
    expect(stepFrom(index("faq"), 1, settled)).toBe(index("reviews"));
    expect(stepFrom(index("reviews"), -1, settled)).toBe(index("faq"));
    expect(stepPosition(index("mentions"), settled)).toEqual({ current: 12, total: 12 });
  });

  it("a business that only ships cannot be on Google Maps: no photos question either", () => {
    expect(settledAnswers(none, { maps: "no_place" })).toEqual({ photos: "no_profile" });
  });

  it("the website is not asked again only when the opening question answered it", () => {
    const website = (places, suggested) => settledAnswers({ places, suggested }, {}).website;
    expect(website(["site"], { website: "yes" })).toBe("yes");
    expect(website(["none"], { website: "no" })).toBe("no");
    expect(website(["social"], { website: "social_only" })).toBeUndefined();
    expect(website(["maps"], {})).toBeUndefined();
    expect(website(["site"], { website: "social_only" })).toBeUndefined(); // an Instagram link as the website
  });

  it("the ends: before the first is the opening screen, after the last is the result", () => {
    expect(stepFrom(0, -1, {})).toBe(-1);
    expect(stepFrom(QUESTIONS.length - 1, 1, {})).toBe(QUESTIONS.length);
    expect(firstUnanswered({ type: "dairy" })).toBe(1);
  });
});

it("a screenshot marks prices only when a price was read", () => {
  expect(suggestFromRows([{ price_min: null }, { price_min: "20" }])).toEqual({ products: "with_prices" });
  expect(suggestFromRows([{ price_min: null }])).toEqual({ products: "no_prices" });
  expect(suggestFromRows([{ price_min: null, variants: [{ name: "קטן", price: "12" }] }])).toEqual({ products: "with_prices" });
  expect(suggestFromRows([])).toEqual({});
});
