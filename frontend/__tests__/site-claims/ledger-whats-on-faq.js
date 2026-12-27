/**
 * Module:   site-claims ledger, the questions on /events and /experiences
 * Purpose:  The answers behind «איך זה עובד?» on the two tabs, each backed by a
 *           test CI runs.
 * Related:  ./ledger.js (the shape of an entry, and where this is spread in) ·
 *           lib/whats-on-faq.js.
 * History:  MEH-4467 (creation, 27/12/2026).
 */
export const WHATS_ON_FAQ_CLAIMS = {
  "events_faq.items.signup.q": { sha: "8d7af06cbca9", noClaim: "a question; its answer carries the claims" },
  "events_faq.items.signup.a": {
    sha: "2563b61f4acc",
    claims: [
      { says: "some sign up with a form on the site", check: "vitest:__tests__/RegistrationCta.test.jsx::success → posts trimmed values and shows the approved confirmation" },
      { says: "others on WhatsApp", check: "vitest:__tests__/RegistrationCta.test.jsx::whatsapp + mobile → «הרשמה בוואטסאפ» to that number" },
      { says: "by phone", check: "vitest:__tests__/RegistrationCta.test.jsx::phone → «התקשרות להרשמה» (tel:)" },
      { says: "or on another site", check: "vitest:__tests__/RegistrationCta.test.jsx::external_url → «להרשמה ←» to the owner's link; none without a link" },
      { says: "no sign-up needed: the page says so, with no button", check: "vitest:__tests__/RegistrationCta.test.jsx::one approved line, and no button, link or form — even with a phone" },
    ],
  },
  "events_faq.items.pay.q": { sha: "386a303f694b", noClaim: "a question; its answer carries the claims" },
  "events_faq.items.pay.a": {
    sha: "dc27cfe2fa2a",
    claims: [
      { says: "the sign-up form says the deal is with the organizer, not with us", check: "vitest:__tests__/RegistrationCta.test.jsx::the opened form carries the not-a-party line; the closed CTA does not" },
    ],
  },
  "events_faq.items.cancel.q": { sha: "026fc169aa90", noClaim: "a question; its answer carries the claims" },
  "events_faq.items.cancel.a": {
    sha: "d3d12517c676",
    claims: [
      { says: "the confirmation email carries the cancel link", check: "pytest:tests/test_meh4337_no_cancel_push.py::test_the_sign_up_confirmation_has_no_cancel_button" },
      { says: "the link cancels the sign-up", check: "pytest:tests/test_meh2763_registrations.py::TestCancel::test_cancel_frees_the_spot_and_tells_the_owner_once" },
      { says: "another way of signing up leaves nothing on the site to cancel", check: "pytest:tests/test_meh2763_registrations.py::TestEventSignup::test_other_methods_take_no_site_signups" },
    ],
  },
  "events_faq.items.full.q": { sha: "baa026acf134", noClaim: "a question; its answer carries the claims" },
  "events_faq.items.full.a": {
    sha: "7a245512964d",
    claims: [
      { says: "a full item with the site form offers the waiting list", check: "vitest:__tests__/RegistrationCta.test.jsx::full site_form → «אין יותר מקומות» and «להצטרף לרשימת ההמתנה», even with a WhatsApp waitlist link" },
      { says: "a freed place is offered by email", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_cancel_offers_the_spot_to_the_first_waiting_once" },
      { says: "the offer email leads to the sign-up", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_waitlist_emails_copy" },
      { says: "the list takes a full event", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_full_event_puts_the_signup_on_the_waitlist" },
    ],
  },
  "events_faq.items.called_off.q": { sha: "8f3ea260f831", noClaim: "a question; its answer carries the claims" },
  "events_faq.items.called_off.a": {
    sha: "497962299d62",
    claims: [
      { says: "cancelling an event emails everyone who signed up", check: "pytest:tests/test_meh3227_delist_cascade.py::TestEventChanges::test_cancelling_an_event_cancels_its_signups" },
      { says: "so does deleting it", check: "pytest:tests/test_meh3227_delist_cascade.py::TestEventChanges::test_deleting_an_event_mails_its_registrants" },
      { says: "and the waiting list", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_the_business_cancelling_the_event_tells_the_waitlist" },
    ],
  },
  "experiences_faq.items.signup.q": { sha: "deb90831fbc0", noClaim: "a question; its answer carries the claims" },
  "experiences_faq.items.signup.a": {
    sha: "676201dfe051",
    claims: [
      { says: "some sign up with a form on the site", check: "vitest:__tests__/RegistrationCta.test.jsx::success → posts trimmed values and shows the approved confirmation" },
      { says: "others on WhatsApp", check: "vitest:__tests__/RegistrationCta.test.jsx::whatsapp + mobile → «הרשמה בוואטסאפ» to that number" },
      { says: "by phone", check: "vitest:__tests__/RegistrationCta.test.jsx::phone → «התקשרות להרשמה» (tel:)" },
      { says: "or on another site", check: "vitest:__tests__/RegistrationCta.test.jsx::external_url → «להרשמה ←» to the owner's link; none without a link" },
    ],
  },
  "experiences_faq.items.arranged.q": { sha: "b9089f2ed4e8", noClaim: "a question; its answer carries the claims" },
  "experiences_faq.items.arranged.a": {
    sha: "20bfffdf2577",
    claims: [
      { says: "the words are the ones on the page, and no date is shown", check: "vitest:__tests__/ExperienceByArrangementVisitor.test.jsx::«מועד בתיאום מראש» + the usual days, no date tile, no «החל מ-»" },
      { says: "the button leads to arranging a date with the business", check: "vitest:__tests__/ExperienceByArrangementVisitor.test.jsx::no date open → «אני רוצה להשתתף» and what happens next" },
    ],
  },
  "experiences_faq.items.pay.q": { sha: "386a303f694b", noClaim: "a question; its answer carries the claims" },
  "experiences_faq.items.pay.a": {
    sha: "c8c67fb3ed4f",
    claims: [
      { says: "the sign-up form says the deal is with the organizer, not with us", check: "vitest:__tests__/RegistrationCta.test.jsx::the opened form carries the not-a-party line; the closed CTA does not" },
    ],
  },
  "experiences_faq.items.cancel.q": { sha: "026fc169aa90", noClaim: "a question; its answer carries the claims" },
  "experiences_faq.items.cancel.a": {
    sha: "c9c259205b2c",
    claims: [
      { says: "the confirmation email carries the cancel link", check: "pytest:tests/test_meh4337_no_cancel_push.py::test_the_sign_up_confirmation_has_no_cancel_button" },
      { says: "the link cancels the sign-up", check: "pytest:tests/test_meh2763_registrations.py::TestCancel::test_cancel_frees_the_spot_and_tells_the_owner_once" },
      { says: "another way of signing up leaves nothing on the site to cancel", check: "pytest:tests/test_meh2763_registrations.py::TestExperienceSignup::test_whatsapp_experience_takes_no_site_signups" },
    ],
  },
  "experiences_faq.items.full.q": { sha: "baa026acf134", noClaim: "a question; its answer carries the claims" },
  "experiences_faq.items.full.a": {
    sha: "de1c7f8a4a4e",
    claims: [
      { says: "a full item with the site form offers the waiting list", check: "vitest:__tests__/RegistrationCta.test.jsx::full site_form → «אין יותר מקומות» and «להצטרף לרשימת ההמתנה», even with a WhatsApp waitlist link" },
      { says: "a freed place is offered by email", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_cancel_offers_the_spot_to_the_first_waiting_once" },
      { says: "the offer email leads to the sign-up", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_waitlist_emails_copy" },
      { says: "the list takes a full workshop", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_full_workshop_takes_a_waitlist_too" },
    ],
  },
};
