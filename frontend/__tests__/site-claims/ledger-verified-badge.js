/**
 * Module:   site-claims ledger, the «מאומת» and «מוצהר» texts
 * Purpose:  The sentences on /about/process and in the feature list that say
 *           who gets the badge, each backed by a test CI runs.
 * Does NOT: hold the badge sentences on /about (ledger.js).
 * Related:  ./ledger.js (the shape of an entry, and where this is spread in).
 * History:  MEH-4467 (split out: ledger.js reached its size limit).
 */
export const VERIFIED_BADGE_CLAIMS = {
  "process.badge.absence_body": {
    sha: "520d503f6af2",
    claims: [
      { says: "a business without the badge is still approved by us and public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "approval without a licence document gives no badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "an owner who claims a page signs the declaration", check: "pytest:tests/test_producer_claim.py::TestClaim::test_claim_links_the_draft_and_stamps_her_declaration" },
      { says: "and cannot take it over without signing", check: "pytest:tests/test_producer_claim.py::TestClaim::test_missing_declaration_is_422_and_links_nothing" },
    ],
  },
  "business_features.items.verified_badge.label": {
    sha: "a4a4de05f19c",
    claims: [
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "the page shows «מאומת» once we checked", check: "pytest:tests/test_meh_762_public_tier_contract.py::test_verified_tier_when_verified_at_set" },
    ],
  },
  "process.badge.h2": { sha: "0c065256d671", noClaim: "a heading; the text under it carries the claims" },
  "process.badge.oneliner": {
    sha: "08846cf2c05d",
    claims: [
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
    ],
  },
  "process.matrix.groupA_desc": {
    sha: "c55be310367e",
    claims: [
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "a lapsed licence drops the badge", check: "pytest:tests/test_meh2520_verification_honesty.py::test_lapsed_licence_drops_the_verified_badge" },
    ],
  },
  "process.matrix.groupB_desc": {
    sha: "e21e5c23d9d6",
    claims: [
      { says: "a business the law exempts, that signed the declaration, is «מוצהר»", check: "pytest:tests/test_meh2520_verification_honesty.py::test_exempt_business_with_a_signed_declaration_is_declared" },
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "process.matrix.intro": {
    sha: "8b99bc8a3d3a",
    claims: [
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business the law exempts, that signed the declaration, is «מוצהר»", check: "pytest:tests/test_meh2520_verification_honesty.py::test_exempt_business_with_a_signed_declaration_is_declared" },
    ],
  },
  "process.steps.badge_aside_title": {
    sha: "5d215605ccc1",
    claims: [
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
    ],
  },
  "process.steps.badge_aside_body": {
    sha: "ed505c0869e5",
    claims: [
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "and it is public without it", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
};
