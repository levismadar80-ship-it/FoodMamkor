/**
 * Module:   site-claims ledger, the workshops joining page
 * Purpose:  Every sentence of /join/for/workshops, tied to the test that holds
 *           it up.
 * Touches:  nothing; spread into SITE_CLAIMS by ./ledger.js.
 * Does NOT: hold the six other joining pages; they are in ./ledger-join-types.js.
 * Related:  frontend/__tests__/site-claims/ledger.js (the shape, and why)
 * History:  MEH-4406 (Sapir 25/12, after two untrue sentences on this page).
 *
 * Not promised, because the code does not do it: places dropping after a
 * sign-up outside the site.
 */
export const JOIN_WORKSHOPS_CLAIMS = {
  "join_types.workshops.cta": {
    sha: "7b92e7cc34c0",
    noClaim: "a button",
  },
  "join_types.workshops.h1": {
    sha: "4ce9930c39cc",
    noClaim: "a heading: the points below it carry the claims",
  },
  "join_types.workshops.hero_alt": {
    sha: "79a68e3fb7b9",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.workshops.intro": {
    sha: "20070bb208d8",
    claims: [
      { says: "a workshop shows its upcoming dates and places", check: "pytest:tests/test_meh3441_session_signups.py::TestReads::test_the_public_page_lists_upcoming_dates_with_places" },
      { says: "people sign up on the site", check: "pytest:tests/test_meh2763_registrations.py::TestExperienceSignup::test_signup_counts_with_the_hosts_own_tally" },
      { says: "photos", check: "vitest:__tests__/ExperienceDetailRedesign.test.jsx::a photo → the cover, sized through Cloudinary" },
      { says: "and the price", check: "vitest:__tests__/ExperienceDetailRedesign.test.jsx::a price → «לאדם»" },
      { says: "people in the area find it: the workshops list is filtered by city", check: "pytest:tests/_test_experiences__p01.py::TestExperienceListing::test_filter_by_city" },
      { says: "a workshop on the list links to its business", check: "pytest:tests/_test_experiences__p02.py::TestHostBusinessLink::test_list_carries_the_business" },
    ],
  },
  "join_types.workshops.list_heading": {
    sha: "18ab2ba0aba7",
    claims: [
      { says: "a business counts only with a live workshop", check: "pytest:tests/test_meh3824_offer_filters.py::TestFlagsMirrorTheirPublicList::test_listed_experience" },
      { says: "the list shows only when three real businesses have a workshop", check: "vitest:__tests__/JoinTypePages.test.jsx::hides the list with two businesses, and when the API is down" },
    ],
  },
  "join_types.workshops.meta_line": {
    sha: "198990880530",
    claims: [
      // «כ־3 דקות» and «בדרך כלל» are estimates; no code holds them (reported).
      { says: "the page itself is free: it is never a paid tool", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "the 3 business days are counted from the submission for review", check: "pytest:tests/test_submission_confirmation_email.py::test_body_carries_every_approved_line_and_both_interpolations" },
      { says: "the admin queue turns red at 3 business days waiting", check: "vitest:__tests__/QueueSlaSummary.test.jsx::3 and above are red" },
    ],
  },
  "join_types.workshops.nav_label": {
    sha: "576e6fd5932b",
    noClaim: "a link name",
  },
  "join_types.workshops.p1_body": {
    sha: "d98c5cbb505c",
    claims: [
      { says: "each date is counted alone", check: "pytest:tests/test_meh3441_session_signups.py::TestSignupPerDate::test_a_full_date_beside_a_free_one" },
      { says: "a full workshop takes a waiting list", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_full_workshop_takes_a_waitlist_too" },
      { says: "a cancel mails the first waiting", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_cancel_offers_the_spot_to_the_first_waiting_once" },
      { says: "of the same date only", check: "pytest:tests/test_meh3441_session_signups.py::TestWaitlistPerDate::test_a_cancel_offers_the_place_to_the_same_date_only" },
      { says: "a group too big for the freed places is passed over", check: "pytest:tests/test_meh3315_party_size_attendance.py::test_a_freed_place_skips_a_party_that_does_not_fit" },
      { says: "the one offered signs up themselves", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_the_offered_visitor_signing_up_keeps_her_row" },
    ],
  },
  "join_types.workshops.p1_title": {
    sha: "d3e016b0ea8a",
    claims: [
      { says: "each date has its own places", check: "pytest:tests/test_meh3441_session_signups.py::TestSignupPerDate::test_a_full_date_beside_a_free_one" },
    ],
  },
  "join_types.workshops.p2_body": {
    sha: "30add753389d",
    claims: [
      { says: "a sign-up gets a confirmation email", check: "pytest:tests/test_meh3441_session_signups.py::TestSignupPerDate::test_the_emails_name_the_date" },
      { says: "with a date, a reminder goes out the day before; with none, it does not", check: "pytest:tests/test_meh3312_registration_reminder.py::test_one_off_workshop_is_reminded_recurring_is_not" },
      { says: "and the day before the date a sign-up chose", check: "pytest:tests/test_meh3441_session_signups.py::test_the_evening_before_a_date_its_sign_ups_are_reminded" },
      { says: "the host's list of a workshop carries name and phone, and is the host's only", check: "pytest:tests/test_meh2763_registrations.py::TestOwnerList::test_experience_list_is_the_hosts_only" },
    ],
  },
  "join_types.workshops.p2_title": {
    sha: "f43d46209380",
    claims: [
      { says: "the owner's list gives each sign-up its date", check: "pytest:tests/test_meh3441_session_signups.py::TestReads::test_the_owner_list_gives_each_sign_up_its_date" },
    ],
  },
  "join_types.workshops.p3_body": {
    sha: "9309719d7afa",
    claims: [
      { says: "one sign-up covers the whole course", check: "pytest:tests/test_meh3898_course_meetings.py::TestCourseSignup::test_one_signup_with_no_date_choice_takes_one_place" },
      { says: "with no date yet, people leave their details", check: "pytest:tests/test_meh4019_by_arrangement.py::TestInterest::test_it_is_stored_as_interested_and_holds_no_place" },
      { says: "and each is mailed once when the host adds dates", check: "pytest:tests/test_meh4019_by_arrangement.py::TestDateOpened::test_every_interested_visitor_is_mailed_once" },
    ],
  },
  "join_types.workshops.p3_title": {
    sha: "f1aad9367094",
    claims: [
      { says: "a course is one item with several meetings", check: "pytest:tests/test_meh3898_course_meetings.py::TestCourseSignup::test_the_public_page_lists_every_meeting" },
      { says: "a workshop can go up with no date", check: "pytest:tests/test_meh4019_by_arrangement.py::TestOwnerSaves::test_no_date_is_needed_and_the_api_sets_the_rest" },
    ],
  },
  "join_types.workshops.points_heading": {
    sha: "5f71f96b9ea6",
    noClaim: "a heading",
  },
  "join_types.workshops.q1_a": {
    sha: "84aa94cb5b8e",
    claims: [
      { says: "a host with a workshop and no product can submit", check: "pytest:tests/test_meh4423_workshop_host_gate.py::test_submit_passes_for_a_workshop_only_host" },
      { says: "the page is hidden until it is approved", check: "pytest:tests/test_meh997_e2e_journeys.py::TestJourney2ProducerRegistration::test_registered_producer_hidden_until_admin_approves" },
    ],
  },
  "join_types.workshops.q1_q": {
    sha: "0b54500edf26",
    noClaim: "a question",
  },
  "join_types.workshops.q2_a": {
    sha: "be327247cd1e",
    claims: [
      { says: "the workshop page keeps to the city", check: "pytest:tests/test_meh4361_home_address_email.py::test_public_experience_page_keeps_the_city_only" },
      { says: "a sign-up gets the address the host entered by email", check: "pytest:tests/test_meh2763_registrations.py::TestExperienceSignup::test_registered_visitor_gets_the_home_address" },
      { says: "a new pin on the map is an area", check: "pytest:tests/test_meh2480_city_centroid.py::TestRegistrationTownOnly::test_geocoded_coordinates_are_kept_and_shown_as_an_area" },
      { says: "an area is not the exact place", check: "pytest:tests/test_meh4423_approximate_point_coords.py::test_an_approximate_point_is_coarsened_on_the_public_page" },
      { says: "unless an exact point was chosen", check: "pytest:tests/test_meh4423_approximate_point_coords.py::test_an_exact_point_keeps_its_coordinates" },
    ],
  },
  "join_types.workshops.q2_q": {
    sha: "00f1329c946e",
    noClaim: "a question",
  },
  "join_types.workshops.q3_q": {
    sha: "d224ce91ac65",
    noClaim: "a question; its answer is pricing.workshop_cost",
  },
  "join_types.workshops.screen_alt": {
    sha: "b8efaf43c894",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.workshops.screen_note": {
    sha: "3d74cb350121",
    noClaim: "a caption: names the screen in the picture",
  },
  "join_types.workshops.trust_hint": {
    sha: "25986494f8c3",
    claims: [
      { says: "the page itself is free: it is never a paid tool", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "seo.join_types.workshops.description": {
    sha: "7c85d15910cd",
    claims: [
      { says: "dates and places", check: "pytest:tests/test_meh3441_session_signups.py::TestReads::test_the_public_page_lists_upcoming_dates_with_places" },
      { says: "sign-up on the site", check: "pytest:tests/test_meh2763_registrations.py::TestExperienceSignup::test_signup_counts_with_the_hosts_own_tally" },
      { says: "a waiting list", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_full_workshop_takes_a_waitlist_too" },
      { says: "a reminder goes out the day before a one-off workshop", check: "pytest:tests/test_meh3312_registration_reminder.py::test_one_off_workshop_is_reminded_recurring_is_not" },
      { says: "and the day before the date a sign-up chose", check: "pytest:tests/test_meh3441_session_signups.py::test_the_evening_before_a_date_its_sign_ups_are_reminded" },
    ],
  },
  "seo.join_types.workshops.title": {
    sha: "ed55ad71b57d",
    noClaim: "a page title",
  },
};
