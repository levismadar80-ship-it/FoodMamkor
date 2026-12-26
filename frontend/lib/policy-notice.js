// @ts-check
/**
 * Module:   policy-notice
 * Purpose:  When the site says «we updated the terms and the privacy policy»
 *           at the top of its pages. /privacy §9 promises an email or a notice
 *           on the site for a material change; until 25/12/2026 nothing in the
 *           code did that (MEH-4467).
 * How to use it: a material change (a new company that gets data, a new use,
 *           less for the visitor) writes what changed in
 *           `sweep_tail.layout.policy_notice_changes` (messages/he.json, en.json) and moves POLICY_NOTICE_UNTIL
 *           about 30 days ahead, in the same PR. A change that is not material
 *           moves neither. Either way __tests__/PolicyNotice.test.jsx asks for
 *           the decision when the terms version or a list of the policy grows.
 * Does NOT: keep anything in the browser: no close button, so no storage key
 *           and no line about it in the policy. It goes away by its date.
 * Related:  components/PolicyNotice.jsx, docs/legal/README.md («סעיף 9»).
 */

/** The last day (Israel date) the notice shows. */
export const POLICY_NOTICE_UNTIL = "2027-01-28";

/** @param {string} today an Israel date, YYYY-MM-DD (lib/israel-date.js) */
export function policyNoticeShows(today) {
  return today <= POLICY_NOTICE_UNTIL;
}
