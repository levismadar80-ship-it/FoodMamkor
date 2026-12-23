// MEH-4407: the presence check's scoring (frontend/lib/presence-check.js).
import { describe, expect, it } from "vitest";
import {
  CATEGORY_MAX,
  QUESTIONS,
  partBand,
  scoreBand,
  scorePresence,
} from "@/lib/presence-check";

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
    expect(r.strengths.map((s) => s.question)).toEqual(["maps", "website", "details", "ai", "products", "ordering", "hours", "updates", "photos", "reviews", "replies", "mentions"]);
  });

  it("worst answers everywhere: 0, twelve gaps, no strengths, biggest loss first", () => {
    const r = scorePresence(answersAt("last"));
    expect(r.score).toBe(0);
    expect(r.band).toBe("weak");
    expect(r.strengths).toEqual([]);
    expect(r.gaps.map((g) => g.fill)).toEqual(["orders", "maps", "ai", "products", "page", "hours", "reviews", "details", "updates", "photos", "mentions", "replies"]);
  });

  it("no reviews yet: replies keep full points and are neither a gap nor a strength", () => {
    const r = scorePresence({ ...answersAt("first"), replies: "none_yet" });
    expect(r.score).toBe(100);
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).not.toContain("replies");
  });

  it("one gap: only ordering by WhatsApp loses 8 points to the orders tool", () => {
    const r = scorePresence({ ...answersAt("first"), ordering: "whatsapp" });
    expect(r.score).toBe(92);
    expect(r.gaps).toEqual([{ question: "ordering", answer: "whatsapp", fill: "orders", lost: 8 }]);
    expect(r.categories.order).toEqual({ score: 32, max: 40 });
  });

  it("no Google profile: photos keep full points and are neither a gap nor a strength", () => {
    const r = scorePresence({ ...answersAt("first"), photos: "no_profile" });
    expect(r.score).toBe(100);
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).not.toContain("photos");
  });

  it("a few photos lose 3 of the 5 photo points to the photos fill", () => {
    const r = scorePresence({ ...answersAt("first"), photos: "few" });
    expect(r.score).toBe(97);
    expect(r.gaps).toEqual([{ question: "photos", answer: "few", fill: "photos", lost: 3 }]);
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
      products: "no_prices", ordering: "whatsapp", hours: "partly", updates: "posts_only", photos: "few", reviews: "few", replies: "sometimes", mentions: "once_twice",
    });
    expect(r.categories).toEqual({ found: { score: 12, max: 40 }, order: { score: 18, max: 40 }, trust: { score: 9, max: 20 } });
    expect(r.score).toBe(39);
  });

  it("a website that is hard on a phone loses 4 of its 10 points", () => {
    const r = scorePresence({ ...answersAt("first"), website: "yes_not_mobile" });
    expect(r.gaps).toEqual([{ question: "website", answer: "yes_not_mobile", fill: "page", lost: 4 }]);
    expect(r.strengths.map((s) => s.question)).not.toContain("website");
  });

  it("customers who bought are only reached by posts: loses 3 of 5 to the updates tool", () => {
    const r = scorePresence({ ...answersAt("first"), updates: "posts_only" });
    expect(r.gaps).toEqual([{ question: "updates", answer: "posts_only", fill: "updates", lost: 3 }]);
  });

  it("trust is 20: reviews 8, photos 5, mentions 4, replies 3", () => {
    const full = (id) => Math.max(...QUESTIONS.find((q) => q.id === id).answers.map((a) => a.points));
    expect([full("reviews"), full("photos"), full("mentions"), full("replies")]).toEqual([8, 5, 4, 3]);
  });

  it("no outside mentions: loses 4 points to a Mehamakor page that mentions you", () => {
    const r = scorePresence({ ...answersAt("first"), mentions: "none" });
    expect(r.score).toBe(96);
    expect(r.gaps).toEqual([{ question: "mentions", answer: "none", fill: "mentions", lost: 4 }]);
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
