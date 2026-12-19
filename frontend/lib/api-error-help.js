// @ts-check
/**
 * Module:   api-error-help
 * Purpose:  Which owner guide explains how to fix a given API error code
 *           (Stripe's `doc_url`, MEH-1943). The error toast shows a «למדריך»
 *           link when the code is listed here.
 * Does NOT: hold copy (the guide titles and the error text live in
 *           messages/*.json) or decide when a toast is shown (lib/errors.js).
 * Rule:     a code goes in only when the guide really tells the owner how to
 *           fix that error, not when it is merely on the same topic.
 *           `ApiErrorHelp.test.js` checks every code has an `error.api` key
 *           and a label `error.mapper.guide.<slug_with_underscores>`, and every
 *           slug is a guide page under
 *           app/[locale]/about/for-businesses/guides/.
 */

/** @type {Readonly<Record<string, string>>} code → guide slug */
export const ERROR_GUIDES = Object.freeze({
  // The guide shows where to choose «מראש» and paste the payment link.
  rescue_paid_mark_needs_prepay: "getting-paid",
});

/**
 * @param {string | null | undefined} code
 * @returns {string | null} the guide's path, or null when no guide fits
 */
export function guideHrefForCode(code) {
  const slug = code ? ERROR_GUIDES[code] : undefined;
  return slug ? `/about/for-businesses/guides/${slug}` : null;
}
