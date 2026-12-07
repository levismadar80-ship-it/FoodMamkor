// MEH-4407: the presence check's scoring (frontend/lib/presence-check.js).
import { describe, expect, it } from "vitest";
import {
  CATEGORY_MAX,
  QUESTIONS,
  scoreBand,
  scorePresence,
} from "@/lib/presence-check";

/** Every question answered with the answer at `pick` (first / last). */
function answersAt(pick) {
  return Object.fromEntries(
    QUESTIONS.map((q) => [q.id, (pick === "first" ? q.answers[0] : q.answers[q.answers.length - 1]).id]),
  );
}

describe("presence check score", () => {
  it("splits 100 points 40 / 40 / 20 across found, order, trust", () => {
    expect(CATEGORY_MAX).toEqual({ found: 40, order: 40, trust: 20 });
  });

  it("best answers everywhere: 100, no gaps, seven strengths", () => {
    const r = scorePresence(answersAt("first"));
    expect(r.score).toBe(100);
    expect(r.band).toBe("strong");
    expect(r.gaps).toEqual([]);
    expect(r.strengths.map((s) => s.question)).toEqual(["maps", "website", "ai", "products", "ordering", "hours", "reviews"]);
  });

  it("worst answers everywhere: 0, seven gaps, no strengths, biggest loss first", () => {
    const r = scorePresence(answersAt("last"));
    expect(r.score).toBe(0);
    expect(r.band).toBe("weak");
    expect(r.strengths).toEqual([]);
    expect(r.gaps.map((g) => g.fill)).toEqual(["reviews", "orders", "maps", "ai", "page", "products", "hours"]);
  });

  it("one gap: only ordering by WhatsApp loses 9 points to the orders tool", () => {
    const r = scorePresence({ ...answersAt("first"), ordering: "whatsapp" });
    expect(r.score).toBe(91);
    expect(r.gaps).toEqual([{ question: "ordering", answer: "whatsapp", fill: "orders", lost: 9 }]);
    expect(r.categories.order).toEqual({ score: 31, max: 40 });
  });

  it("a typical home bakery: Instagram, WhatsApp orders, no prices", () => {
    const r = scorePresence({
      type: "bakery", maps: "unsure", website: "social_only", ai: "unknown",
      products: "no_prices", ordering: "whatsapp", hours: "partly", reviews: "few",
    });
    expect(r.categories).toEqual({ found: { score: 11, max: 40 }, order: { score: 19, max: 40 }, trust: { score: 10, max: 20 } });
    expect(r.score).toBe(40);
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
});
