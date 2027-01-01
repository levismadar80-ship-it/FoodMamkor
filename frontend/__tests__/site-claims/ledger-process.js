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
};
