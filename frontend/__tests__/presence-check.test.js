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

  it("best answers everywhere: 100, no gaps, ten strengths", () => {
    const r = scorePresence(answersAt("first"));
    expect(r.score).toBe(100);
    expect(r.band).toBe("strong");
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).toEqual(["maps", "website", "details", "ai", "products", "ordering", "hours", "reviews", "replies", "mentions"]);
  });

  it("worst answers everywhere: 0, ten gaps, no strengths, biggest loss first", () => {
    const r = scorePresence(answersAt("last"));
    expect(r.score).toBe(0);
    expect(r.band).toBe("weak");
    expect(r.strengths).toEqual([]);
    expect(r.gaps.map((g) => g.fill)).toEqual(["orders", "maps", "products", "hours", "ai", "reviews", "page", "details", "mentions", "replies"]);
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
    expect(r.gaps).toEqual([{ question: "ordering", answer: "whatsapp", fill: "orders", lost: 9 }]);
    expect(r.categories.order).toEqual({ score: 31, max: 40 });
  });

  it("a typical home bakery: Instagram, WhatsApp orders, no prices", () => {
    const r = scorePresence({
      type: "bakery", maps: "unsure", website: "social_only", details: "unsure", ai: "unknown",
      products: "no_prices", ordering: "whatsapp", hours: "partly", reviews: "few", replies: "sometimes", mentions: "once_twice",
    });
    expect(r.categories).toEqual({ found: { score: 12, max: 40 }, order: { score: 19, max: 40 }, trust: { score: 10, max: 20 } });
    expect(r.score).toBe(41);
  });

  it("trust is 20: reviews 11, replies 4, mentions 5", () => {
    const full = (id) => Math.max(...QUESTIONS.find((q) => q.id === id).answers.map((a) => a.points));
    expect([full("reviews"), full("replies"), full("mentions")]).toEqual([11, 4, 5]);
  });

  it("no outside mentions: loses 5 points to a Mehamakor page that mentions you", () => {
    const r = scorePresence({ ...answersAt("first"), mentions: "none" });
    expect(r.score).toBe(95);
    expect(r.gaps).toEqual([{ question: "mentions", answer: "none", fill: "mentions", lost: 5 }]);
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
