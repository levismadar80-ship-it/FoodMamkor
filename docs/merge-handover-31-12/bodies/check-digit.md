
## What

Sapir asked (31/12/2026) whether an ID number is really checked. It was not: the server only counted nine digits, so a typing mistake was saved and shown to customers.

- **Business or ID number:** a new number must pass its check digit (one sum for ID, business and company numbers), on the server and in the form. It covers the owner's settings, the admin's on-behalf setup and the AI connector. A number already saved is not checked again, so no business is locked out of its other settings.
- **Phones:** `0000000000` and a mobile with a digit missing are refused, also for a gift's recipient and an order.
- **Links:** `https://` with no real address after it is refused.
- **Where the message appears:** under the field itself, with the cursor back in it. It used to show far down by the save button, where «המספר» did not say which number.
- **A private rating of a rescue bag** took a photo address from any site; now only the buyer's own upload, like a public review.
- **So it does not come back:** `tests/test_typed_fields_refuse_mistakes.py` walks every request body the server takes and sends mistyped phones, links, emails and tax numbers. A new field of these kinds without a check fails it; a field checked in another place is listed with the place.

The first commit only swaps the made-up number in the tests for one whose check digit is right.

**Worth knowing:** the contact card sends all its fields together, so a business that already has a broken phone or link saved gets the error at its next save of that card, and has to fix it.

## Big sites

- [Baymard, guideline 582](https://baymard.com/guidelines/582-luhn-validation): check a card number's check digit in the form, so a typing mistake is caught there. Israeli numbers use the same kind of digit.
- [Stripe](https://docs.stripe.com/billing/customer/tax-ids): checks the format of a tax ID, and some countries against the government register. We check the digit only.

## Real data

the 35 live businesses' 33 phones and 55 links went through the new checks: all accepted, so no published business is stopped. Drafts were not read.

**Not covered:** a date far in the future (year 2999) and free text with no meaning.

Cause: the format check of MEH-3216 looked at length only, and no test asked what each field means.
Siblings: `startswith\(\("https?://", "https?://"\)\)|scheme not in \("http", "https"\)` without `WEB_HOST_RE` hit the old bug in backend/app/schemas/admin_review.py; found 7, fixed 5, left 2: site_scan.py opens the link and reports one that fails, ReviewEvidence.jsx is a comment. The new test covers every phone, link, email and tax-number field.
Prevents: tests/test_typed_fields_refuse_mistakes.py
Existing solution: python-stdnum has the same check but is LGPL; the sum is five lines. Schemathesis (already here) finds a 500, not a wrong value saved quietly
Business types: all ten; every business that takes orders fills the same field, and a sole trader's ID number passes the same sum
Privacy: no new data is collected, kept or sent; the number was already asked for
Cold read: a separate Haiku subagent that did not write the copy, order settings and contact screens, 5 strings, 0 fixed
Copy approved: under the 09/12 generic-copy rule
Screenshots: https://claude.ai/artifact/3jMynicKvAi25r4oENbY65 (phone 390 and desktop 1280, the error state)
Own pictures: the error state, which needs a wrong number typed and a tap
Terms: n/a — the terms do not say how the number is checked
Self-check: both pictures opened and read; no sideways scroll at either width; Chromium only
Screen order: n/a — an error line in an existing field; nothing added or moved
Security review: no findings (auth, ownership and input handling of the changed routes, by the reviewer below)
Outreach: n/a — no outreach text says how the number is checked
Script: a one-off replace of 512345678 with 512345679 in the tests, a commit of its own
Reuse: `_url_scheme_validator`, `canonical_phone` and the settings guard extended; python-stdnum not used (LGPL)
New tests: `test_typed_fields_refuse_mistakes.py`: no existing test walks the request bodies by meaning; Schemathesis finds only a 500
Reviewer: Sonnet ×1 pass (refused good values, old saved numbers, the exception list, security, docs): 3 findings, none in sign-in or ownership; the photo address and two loose links fixed, the contact card answered above
Fable: not needed — no question was left open
Skills: hebrew-content-writer, clarify, screenshot-review; web-design-guidelines not run — an error line in an existing field

Refs MEH-3216
Fix proof: PROVEN - 61 tests fail without the fix
Remaining: nothing in this change

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2a9DUGDYBBYeSNjDSe
