
## Summary

The email that asks for a review after an order gets a stop link and the one-click unsubscribe header, and it leaves only between 9:00 and 20:00 Israel time. Nor does it leave on Shabbat or a festival, whichever business it is about: what falls there goes out the next morning at 9:00 (Sapir left this one to the thread, cmsg_012An1cYf6zVpChkmTfa5HWaX5f23xMpX4SwskNVUhFr5y; the cart reminder already works this way). Sapir approved both on 31/12/2026 (cmsg_012An1cYf6zVpChkmTfa5HWa4pjkwiVT5vgdhnWhUbQyhb, cmsg_012An1cYf6zVpChkmTfa5HWaReHhbx9QYbp69yHzpFz1BY).

Stacks on `feature/meh-4069-one-email-a-day` and `feature/meh-4069-email-stops`: merge those two first.

## Type

- [x] Feature

Skills: hebrew-content-writer, clarify, screenshot-review, simplify
Reuse: `email_link_token` (the same signed links as the cart reminder), `EmailLinkUnsubscribe` (the same page), `email_stops`, the order outbox.
New tests: `test_meh4069_review_request_stop.py`: the link and header, one press for all businesses, a token of another list is refused, address change, account deletion, the hours when the row is written and again at the send. `CartReminder.test.jsx` runs on both pages.
Existing solution: the cart reminder's stop is a consent row of an account; here there was no consent to end, so a small table of addresses.
Announced: n/a — one line in an email.
Privacy: new table `review_request_stops` (address, time). Needed to honour the stop; deleted with an account whose address was verified, and listed in the retention and columns registers.
Business types: n/a — the email is the same for every business that takes orders.
Copy approved: under Sapir's «תבדוק ותאשר כל מה שצריך» (cmsg_012An1cYf6zVpChkmTfa5HWaAhhz9WDTpfnVoFhyK6uvEq): «להפסקת מיילים שמבקשים ביקורת», «הפסקת מיילים שמבקשים ביקורת», «המיילים שמבקשים ביקורת הופסקו», «לא נשלח לכם עוד מיילים שמבקשים ביקורת, על שום בית עסק. עדכונים על ההזמנות שלכם ימשיכו להגיע.», «לא נשלח עוד מיילים שמבקשים ביקורת.»
Cold read: a fresh Sonnet subagent, from the pictures alone: the email, the link and both pages are clear. The first sentence of the page read clunky and was reworded after it. Not changed: the email's own heading and the error text, which the cart reminder shares.
Real data: n/a — production is not readable from here.
Reviewer: Sonnet, fresh subagent, 6 findings. Fixed: the end of Shabbat, a retry or a day's wait could send at night; a second address change before the first was verified lost the stop; the wording above; two stale comments. Declined: a link in an email sent to an old address stops that address only, because the link proves only that address; every new email carries its own link.
Fable: not needed — the migration only adds one table, nothing existing is read or changed.
Replaces: nothing — the rule files gain the new email rule, no earlier decision ends.
FAQ: n/a — no question speaks of review emails.
Outreach: n/a — the outreach messages do not mention it.
Security review: read by hand against the /security-review list: no findings. The token is signed, bound to this list and to one address; GET only redirects, POST writes; both are rate limited.
Siblings: the cart reminder and the holiday email already have a stop link. `registration_review_request` (PR 8404) does not: it must ask `review_request_stop.is_stopped` and carry the link.
Screens: phone, tablet and computer: one short centred message and a button, the same page as the cart reminder's.
Screenshots: https://drive.google.com/drive/folders/1IpWsTXa2KZ3s584TsUJ_A4BUstddvF29
Self-check: 390, 768, 1440, English and the error state at 390, and the email in both languages, read by the builder and measured with `screenChecks` (the pages): no problems.

## Big sites

Google and Yahoo ask senders for a one-click unsubscribe in email that is not about the transaction itself, and a link in the body beside it. This email had neither.

Shabbat: sources disagree on the best day abroad (PowerReviews found Wednesday and Saturday convert best; Mailchimp and Feefo say midweek), and no Israeli shop's practice was found. Decided by consistency with this site's other emails that can wait.

`unwired-route-baseline` gains one row for the one-click address: mail apps call it, not the site, the same as the cart reminder's row.
The migration only adds a table. `down_revision` is `b8d2f6a4c1e7`; if another revision lands first, point it at the new head.
`tests/conftest.py` opens the hours for the suite, which also runs at night; the tests of the hours set the real ones back.

Refs MEH-4069

Remaining: nothing in this PR; the card stays open for the WhatsApp version.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2bKFkdFdMzdmMNYgfH
