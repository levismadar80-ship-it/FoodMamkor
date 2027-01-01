// The claims of /about/process that this file's neighbour, ledger.js, had no room
// for (file-size-ratchet, 1500 lines).
export const PROCESS_CLAIMS = {
  "process.cta.submit": { sha: "205f50c98b53", noClaim: "a button's label, the one every link to /register/producer carries" },
  "process.crosslink_from_about": {
    sha: "97cf6cb7c893",
    claims: [
      { says: "every business waits for an admin's approval", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
    ],
  },
  "process.steps.s1_body": {
    sha: "cbef67c92d52",
    claims: [
      { says: "the form asks what the business sells and sends it with the city", check: "vitest:__tests__/RegisterProducerClient-01.test.jsx::submit body carries city, fulfilment booleans (+ producer_name, category_ids, declaration_accepted) on the new-registration path" },
      { says: "the form does not go on without a city", check: "vitest:__tests__/RegisterProducerClient-02.test.jsx::A — empty city still blocks the DETAILS advance (control)" },
      { says: "nothing goes live before an admin approves it", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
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
  "process.matrix.caveat": {
    sha: "d14784e8c429",
    claims: [
      { says: "the process is personal: every business waits for an admin's approval", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "«דברו איתנו» opens the contact page", check: "vitest:__tests__/AboutProcessMatrix.test.jsx::«דברו איתנו» under the table opens the contact page" },
    ],
  },
  "process.matrix.groupB_doc": {
    sha: "2ab24dfe16ec",
    claims: [
      { says: "a document that was checked grants «מאומת»", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "process.matrix.docB.permit": {
    sha: "0535dfba915a",
    claims: [
      { says: "a licence or an exemption, once checked, grants «מאומת»", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "process.matrix.docB.local": {
    sha: "473fed38a264",
    claims: [
      { says: "an exemption, once checked, grants «מאומת»", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "process.matrix.docB.cosmetics": {
    sha: "f4aade662ad7",
    claims: [
      { says: "a cosmetics registration, once checked, grants «מאומת»", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "process.matrix.docB.none": {
    sha: "219ba61df488",
    claims: [
      { says: "a business that showed no document is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
    ],
  },
  // The other pages of the same screen review (MEH-4821).
  "recommend.field_contact_label": {
    sha: "d9bb4caa986f",
    claims: [
      { says: "no way to reach the business: an error, nothing is sent", check: "vitest:__tests__/RecommendBusiness.test.jsx::no contact method → field error, and NOTHING is posted" },
    ],
  },
  "recommend.field_contact_hint": {
    sha: "96e719fb416c",
    claims: [
      { says: "one way is enough", check: "vitest:__tests__/RecommendBusiness.test.jsx::a phone alone satisfies the contact rule" },
    ],
  },
  "recommend.field_reason_label": { sha: "f81341dee41b", noClaim: "a field's name" },
  "recommend.field_suggester_name_label": { sha: "dd1aecb12252", noClaim: "a field's name" },
  "about.consumer.cta.heading": { sha: "71b062ac9bb5", noClaim: "an invitation; the button under it opens the sign-up" },
  "join.h1": { sha: "b5dd2d069ddc", noClaim: "a headline; the sections under it carry the claims" },
  "about_badges.season_body": {
    sha: "b99fbdaf563b",
    claims: [
      { says: "a seasonal badge is there only in its season", check: "pytest:tests/test_meh4159_cert_badges.py::test_season_by_slug_and_month" },
    ],
  },
};
