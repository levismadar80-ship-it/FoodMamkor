// @ts-check
/**
 * Module:   review-invite
 * Purpose:  Keep the owner's "request a review" token (`?rt=` on the shared
 *           link) for the producer it was minted for, so ReviewsSection can
 *           unlock the form and forward it as `review_token`.
 * Does NOT: verify the token — the server does (reviews.py
 *           `_invited_by_token`: signature, expiry, scope, producer binding).
 *           A wrong or stale token here only shows a form whose submit 403s,
 *           exactly like the WhatsApp-click gate it stands in for.
 * Related:  components/ReviewsSection.jsx; backend producer_me.py
 *           `GET /producers/me/review-link` (mints the URL).
 * History:  MEH-1428 chunk 2 (MEH-2330).
 *
 * sessionStorage, keyed per producer: the link is opened in a tab, the
 * customer usually has to log in first, and the login round-trip drops the
 * query string — the tab-scoped copy survives it without outliving the tab.
 */

const keyFor = (producerId) => `review_invite_${producerId}`;

/** Store `?rt=` from `search` (a location.search string) for this producer, then return the token on file. */
export function captureReviewInvite(producerId, search) {
  if (!producerId) return null;
  const rt = new URLSearchParams(search || "").get("rt") || null;
  try {
    if (rt) sessionStorage.setItem(keyFor(producerId), rt);
    // eslint-disable-next-line no-restricted-syntax -- restores a draft the visitor typed on this page earlier; the field it fills is already on screen
    return sessionStorage.getItem(keyFor(producerId));
  } catch {
    // Storage blocked (cookies off / some private modes): the token in the URL
    // still counts for this page view — it just won't survive a login detour.
    return rt;
  }
}

/**
 * The token on file for this producer without writing anything: `?rt=` in
 * `search` wins, else the stored copy. A render-time read (MEH-4467); the
 * write stays in `captureReviewInvite`, called from an effect.
 * @param {string | number | null | undefined} producerId
 * @param {string} search a location.search string
 * @returns {string | null}
 */
export function peekReviewInvite(producerId, search) {
  if (!producerId) return null;
  const rt = new URLSearchParams(search || "").get("rt") || null;
  if (rt) return rt;
  try {
    // eslint-disable-next-line no-restricted-syntax -- the invite token kept across the login detour; read after hydration only (useStoredValue's server value is null)
    return sessionStorage.getItem(keyFor(producerId));
  } catch {
    // cannot read: no invite token, the review is sent as an ordinary one
    return null;
  }
}
