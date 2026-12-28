// MEH-4407 (Sapir 23/12): the opening question fits every business: what it
// marks, and which questions it makes unnecessary.
import { describe, it, expect } from "vitest";
import { firstUnanswered, settledAnswers, stepFrom, stepPosition, suggestFromPlaces, togglePlace } from "@/lib/presence-flow";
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
    [["site", "maps"], {}],
    [["social", "whatsapp"], { website: "social_only", ordering: "whatsapp" }],
    [["whatsapp", "ordering", "maps"], { ordering: "online" }],
    [["none"], { website: "no", maps: "no", products: "no" }],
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

  it("nothing picked asks all fourteen", () => {
    expect(settledAnswers(none, {})).toEqual({});
    expect(stepPosition(13, {})).toEqual({ current: 14, total: 14 });
  });

  const settle = (places, answers = {}) => settledAnswers({ places, suggested: suggestFromPlaces(places) }, answers);
  const asked = (places, answers) => QUESTIONS.map((q) => q.id).filter((id) => !settle(places, answers)[id]);

  it("how many questions each kind of business is asked", () => {
    for (const [kind, places, answers, count] of /** @type {const} */ ([
    ["a bakery with a site and many Google reviews", ["site", "maps"], { maps: "yes_reviews" }, 13],
    ["Instagram and WhatsApp, not on Google", ["social", "whatsapp"], { maps: "no", reviews: "almost_none" }, 10],
    ["Instagram, few Google reviews", ["social"], { maps: "yes_few_reviews" }, 12],
    ["WhatsApp only, not on Google", ["whatsapp"], { maps: "no", reviews: "few" }, 12],
    ["Wolt and Google", ["ordering", "maps"], { maps: "yes_reviews" }, 12],
    ["not online yet", ["none"], {}, 5],
    ])) expect(asked(places, answers), kind).toHaveLength(count);
  });

  it("not online yet: only what still applies is asked", () => {
    expect(asked(["none"], {})).toEqual(["type", "maps", "ordering", "hours", "mentions"]);
    expect(asked(["none"], { maps: "no_place" })).toEqual(["type", "maps", "ordering", "hours", "mentions"]);
    expect(asked(["none"], { maps: "yes_no_reviews" })).toContain("reviews"); // listed after all
  });

  it("no Google profile: the photos there are not asked, forward or back", () => {
    const settled = settledAnswers(none, { maps: "no" });
    expect(settled).toEqual({ photos: "no_profile" });
    expect(stepFrom(index("updates"), 1, settled)).toBe(index("reviews"));
    expect(stepFrom(index("reviews"), -1, settled)).toBe(index("updates"));
    expect(stepPosition(index("mentions"), settled)).toEqual({ current: 13, total: 13 });
  });

  it("a business with no fixed place is not asked about photos on Google Maps", () => {
    expect(settledAnswers(none, { maps: "no_place" })).toEqual({ photos: "no_profile" });
    expect(settle(["social"], { maps: "no_place" }).details).toBe("one_place");
  });

  it("the maps answer says how many reviews there are; hardly any means none to reply to", () => {
    expect(settle([], { maps: "yes_reviews" })).toEqual({ reviews: "many" });
    expect(settle([], { maps: "yes_few_reviews" })).toEqual({ reviews: "few" });
    expect(settle([], { maps: "yes_no_reviews" })).toEqual({}); // there may be reviews on Facebook
    expect(settle([], { reviews: "almost_none" })).toEqual({ replies: "none_yet" });
  });

  it("the same details everywhere is asked only from two places on", () => {
    expect(settle(["social"], { maps: "no" }).details).toBe("one_place");
    expect(settle(["social"], { maps: "unsure" }).details).toBeUndefined();
    expect(settle(["social", "ordering"], { maps: "no" }).details).toBeUndefined();
    // A website she tells us about only in the website question counts too.
    expect(settle(["whatsapp"], { maps: "yes_reviews", website: "yes" }).details).toBeUndefined();
    expect(settle(["maps"], { maps: "yes_reviews", website: "social_only" }).details).toBeUndefined();
    expect(settle(["maps"], { maps: "yes_reviews", website: "no" }).details).toBe("one_place");
  });

  it("what the opening question said is not asked again", () => {
    const website = (places, suggested) => settledAnswers({ places, suggested }, {}).website;
    expect(website(["site"], {})).toBeUndefined(); // asked how it reads on a phone
    expect(website(["none"], { website: "no" })).toBe("no");
    expect(website(["social"], { website: "social_only" })).toBe("social_only");
    expect(website(["maps"], {})).toBeUndefined();
    expect(website(["site"], { website: "social_only" })).toBeUndefined(); // an Instagram link as the website
    expect(settle(["ordering"]).ordering).toBe("online");
    expect(settle(["whatsapp"]).ordering).toBeUndefined(); // found there, may order by phone
  });

  it("every settled answer is a real answer of its question", () => {
    for (const places of [["site"], ["social"], ["whatsapp"], ["ordering"], ["none"]]) {
      for (const maps of ["yes_reviews", "yes_few_reviews", "no"]) {
        for (const [id, value] of Object.entries(settle(places, { maps }))) {
          expect(QUESTIONS[index(id)].answers.map((a) => a.id)).toContain(value);
        }
      }
    }
  });

  it("the ends: before the first is the opening screen, after the last is the result", () => {
    expect(stepFrom(0, -1, {})).toBe(-1);
    expect(stepFrom(QUESTIONS.length - 1, 1, {})).toBe(QUESTIONS.length);
    expect(firstUnanswered({ type: "dairy" })).toBe(1);
  });
});
