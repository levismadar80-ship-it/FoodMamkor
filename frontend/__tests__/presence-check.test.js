// MEH-4407: the presence check's scoring (frontend/lib/presence-check.js).
import { describe, expect, it } from "vitest";
import {
  CATEGORY_MAX,
  QUESTIONS,
  partBand,
  scoreBand,
  scorePresence,
} from "@/lib/presence-check";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

/** Every question answered with the answer at `pick` (first / last). */
function answersAt(pick) {
  return Object.fromEntries(
    QUESTIONS.map((q) => {
      // «no reviews yet» is neutral, not the worst answer: skip it for "last".
      const scored = q.answers.filter((a) => !a.neutral);
      return [q.id, (pick === "first" ? scored[0] : scored[scored.length - 1]).id];
    }),
  );
}

describe("presence check score", () => {
  it("splits 100 points 40 / 40 / 20 across found, order, trust", () => {
    expect(CATEGORY_MAX).toEqual({ found: 40, order: 40, trust: 20 });
  });

  it("best answers everywhere: 100, no gaps, twelve strengths", () => {
    const r = scorePresence(answersAt("first"));
    expect(r.score).toBe(100);
    expect(r.band).toBe("strong");
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).toEqual(["maps", "website", "details", "ai", "products", "ordering", "hours", "faq", "photos", "reviews", "replies", "mentions"]);
  });

  it("worst answers everywhere: 0, twelve gaps, no strengths, biggest loss first", () => {
    const r = scorePresence(answersAt("last"));
    expect(r.score).toBe(0);
    expect(r.band).toBe("weak");
    expect(r.strengths).toEqual([]);
    expect(r.gaps.map((g) => g.fill)).toEqual(["orders", "maps", "ai", "page", "products", "hours", "reviews", "details", "photos", "faq", "mentions", "replies"]);
  });

  it("no reviews yet: replies keep full points and are neither a gap nor a strength", () => {
    const r = scorePresence({ ...answersAt("first"), replies: "none_yet" });
    expect(r.score).toBe(100);
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).not.toContain("replies");
  });

  it("one gap: only ordering by WhatsApp loses 9 points to the orders tool", () => {
    const r = scorePresence({ ...answersAt("first"), ordering: "whatsapp" });
    expect(r.score).toBe(91);
    expect(r.gaps).toEqual([{ question: "ordering", answer: "whatsapp", fill: "orders", lost: 9, unchecked: false }]);
    expect(r.categories.order).toEqual({ score: 31, max: 40 });
  });

  it("no Google profile: photos keep full points and are neither a gap nor a strength", () => {
    const r = scorePresence({ ...answersAt("first"), photos: "no_profile" });
    expect(r.score).toBe(100);
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).not.toContain("photos");
  });

  it.each([["maps", "no_place"], ["details", "one_place"]])("%s «%s» does not apply: full points, neither a gap nor a strength", (question, answer) => {
    const r = scorePresence({ ...answersAt("first"), [question]: answer });
    expect(r.score).toBe(100);
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).not.toContain(question);
  });

  it("a few photos lose 3 of the 5 photo points to the photos fill", () => {
    const r = scorePresence({ ...answersAt("first"), photos: "few" });
    expect(r.score).toBe(97);
    expect(r.gaps).toEqual([{ question: "photos", answer: "few", fill: "photos", lost: 3, unchecked: false }]);
    expect(r.categories.trust).toEqual({ score: 17, max: 20 });
  });

  it("a few reviews lose 4 of the 8 review points, replying sometimes loses 2 of 3", () => {
    const r = scorePresence({ ...answersAt("first"), reviews: "few", replies: "sometimes" });
    expect(r.score).toBe(94);
    expect(r.gaps.map((g) => [g.question, g.lost])).toEqual([["reviews", 4], ["replies", 2]]);
    expect(r.categories.trust).toEqual({ score: 14, max: 20 });
  });

  it("a typical home bakery: Instagram, WhatsApp orders, no prices", () => {
    const r = scorePresence({
      type: "bakery", maps: "unsure", website: "social_only", details: "unsure", ai: "unknown",
      products: "no_prices", ordering: "whatsapp", hours: "partly", faq: "partly", photos: "few", reviews: "few", replies: "sometimes", mentions: "once_twice",
    });
    expect(r.categories).toEqual({ found: { score: 12, max: 40 }, order: { score: 19, max: 40 }, trust: { score: 9, max: 20 } });
    expect(r.score).toBe(40);
  });

  // 23/12: eight owners walked through the check; «we have not checked» came back
  // to all of them as «AI does not know you», first on the list.
  it("what she has not checked is marked so, and comes after what is missing", () => {
    const r = scorePresence({ ...answersAt("first"), maps: "unsure", details: "unsure", ai: "unknown", replies: "sometimes" });
    expect(r.gaps.map((g) => [g.question, g.unchecked])).toEqual([["replies", false], ["maps", true], ["ai", true], ["details", true]]);
    expect(r.score).toBe(75);
  });

  it.each([["he", he], ["en", en]])("every answer that is a gap has a line of its own in %s, and no line is left over", (_locale, messages) => {
    const wanted = QUESTIONS.filter((q) => q.category).flatMap((q) => {
      const full = Math.max(...q.answers.map((x) => x.points));
      return q.answers.filter((x) => !x.neutral && x.points < full).map((x) => `${q.id}.${x.id}`);
    });
    const lines = Object.entries(messages.presence_check.result.gap).flatMap(([q, by]) => Object.entries(by).map(([x, text]) => [`${q}.${x}`, text]));
    expect(lines.map(([key]) => key).sort()).toEqual([...wanted].sort());
    expect(new Set(lines.map(([, text]) => text)).size).toBe(lines.length);
  });

  it("answers to repeat questions only in part: loses 2 of 4 to the questions tool, «order» stays 40", () => {
    const r = scorePresence({ ...answersAt("first"), faq: "partly" });
    expect(r.score).toBe(98);
    expect(r.gaps).toEqual([{ question: "faq", answer: "partly", fill: "faq", lost: 2, unchecked: false }]);
    expect(r.categories.order).toEqual({ score: 38, max: 40 });
  });

  it("trust is 20: reviews 8, photos 5, mentions 4, replies 3", () => {
    const full = (id) => Math.max(...QUESTIONS.find((q) => q.id === id).answers.map((a) => a.points));
    expect([full("reviews"), full("photos"), full("mentions"), full("replies")]).toEqual([8, 5, 4, 3]);
  });

  it("no outside mentions: loses 4 points to a Mehamakor page that mentions you", () => {
    const r = scorePresence({ ...answersAt("first"), mentions: "none" });
    expect(r.score).toBe(96);
    expect(r.gaps).toEqual([{ question: "mentions", answer: "none", fill: "mentions", lost: 4, unchecked: false }]);
  });

  it("the business type is never scored", () => {
    const base = scorePresence(answersAt("first")).score;
    for (const type of QUESTIONS[0].answers) {
      expect(scorePresence({ ...answersAt("first"), type: type.id }).score).toBe(base);
    }
  });

  it("refuses an incomplete set of answers", () => {
    const partial = Object.fromEntries(Object.entries(answersAt("first")).filter(([id]) => id !== "reviews"));
    expect(() => scorePresence(partial)).toThrow(/reviews/);
  });

  it("bands: 80+ strong, 50-79 partial, under 50 weak", () => {
    expect([scoreBand(80), scoreBand(79), scoreBand(50), scoreBand(49)]).toEqual(["strong", "partial", "partial", "weak"]);
  });

  it("a part's band is its share of the part: 32/40 strong, 19/40 weak, 10/20 partial", () => {
    expect([partBand({ score: 32, max: 40 }), partBand({ score: 19, max: 40 }), partBand({ score: 10, max: 20 })]).toEqual(["strong", "weak", "partial"]);
  });
});

// 21/12: two PRs each added a question and the page still promised 11.
describe("the number of questions the copy promises", () => {
  it.each([
    ["he", he],
    ["en", en],
  ])("matches the quiz in %s", (_locale, messages) => {
    const promised = [
      messages.seo.presence_check.description,
      messages.seo.presence_check.og_description,
      messages.presence_check.lead,
    ].map((text) => Number(text.match(/\d+/)?.[0]));
    expect(promised).toEqual([QUESTIONS.length, QUESTIONS.length, QUESTIONS.length]);
  });
});
