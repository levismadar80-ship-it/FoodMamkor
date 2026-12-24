// @ts-check

/**
 * Module:   review-excerpt
 * Purpose:  Pick the one review quote a rescue bag's page shows
 *           (ReviewExcerpt): the newest review on page 1 that has text, cut
 *           to 120 characters.
 * Does NOT: read anything. The server page ([slug]/page.js) and the browser
 *           (ReviewExcerpt, when the server sent nothing) both hand it page 1
 *           of GET /producers/{id}/reviews.
 * Related:  app/[locale]/producer/[id]/components/ReviewExcerpt.jsx,
 *           lib/reviews-page.js (the browser's read).
 * History:  MEH-4467 (the business page no longer shows the quote);
 *           MEH-3950 · MEH-4143 (creation): the quote arrived ~1.5 s after the
 *           page and pushed the contact card and everything under it down
 *           116px on a phone (CLS 0.06–0.10, load guard). It is now picked on
 *           the server and sent with the page.
 */

export const REVIEW_EXCERPT_MAX_LEN = 120;

/**
 * @param {any} page page 1 of the reviews endpoint (newest first)
 * @returns {string | null} the quote, or null when no review on it has text
 */
export function excerptFromReviewsPage(page) {
  const reviews = Array.isArray(page?.reviews) ? page.reviews : [];
  // Newest-first order → the first with a non-empty body is the most recent
  // review that has text; rating-only reviews are skipped.
  const withText = reviews.find((rv) => typeof rv?.body === "string" && rv.body.trim());
  if (!withText) return null;
  const body = withText.body.trim();
  return body.length > REVIEW_EXCERPT_MAX_LEN ? `${body.slice(0, REVIEW_EXCERPT_MAX_LEN).trimEnd()}…` : body;
}
