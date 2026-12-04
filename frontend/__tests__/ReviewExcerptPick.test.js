// MEH-3950 · MEH-4143: the one quote rule, shared by the server page and the
// browser (lib/review-excerpt.js).
import { describe, it, expect } from "vitest";
import { excerptFromReviewsPage, REVIEW_EXCERPT_MAX_LEN } from "@/lib/review-excerpt";

describe("excerptFromReviewsPage", () => {
  it("returns null for no page, no reviews, and reviews with no text", () => {
    expect(excerptFromReviewsPage(null)).toBeNull();
    expect(excerptFromReviewsPage({ reviews: [] })).toBeNull();
    expect(excerptFromReviewsPage({ reviews: [{ body: null }, { body: "  " }] })).toBeNull();
  });

  it("picks the first review with text, trimmed", () => {
    expect(excerptFromReviewsPage({ reviews: [{ body: "" }, { body: "  טעים מאוד " }, { body: "ישן" }] })).toBe("טעים מאוד");
  });

  it("cuts a long review at the limit and adds an ellipsis", () => {
    const out = excerptFromReviewsPage({ reviews: [{ body: "ב".repeat(REVIEW_EXCERPT_MAX_LEN + 30) }] });
    expect(out).toBe(`${"ב".repeat(REVIEW_EXCERPT_MAX_LEN)}…`);
  });
});
