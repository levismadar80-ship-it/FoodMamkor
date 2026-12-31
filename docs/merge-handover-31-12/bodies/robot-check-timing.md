
## Summary

The hidden robot check is live and works, but it takes about 10 s in an automated desktop browser (31/12/2026), and it began only with the first character typed. A short form or a chat question could still wait at the send. On Sapir's phone it does not feel slow; she approved starting it sooner anyway.

- The check now starts when a person enters a field, so the seconds before the first key count too. It still runs on typing, which asks for a new token once the old one is too old to send.
- The chat and the four small windows (three reports, category request) focus a field by themselves on opening, so there a press inside the form starts it. Whoever only opens one is not checked.
- New event `human_check_wait` (`form`, `result`, `ms`): how long each send waited for the check, on counted visits only. It answers whether real visitors wait, which no lab run can.

Still not started at page load: whoever only reads is not checked, and /privacy says so. Refers to MEH-4467, which stays open.

## Reuse

Reuse: `lib/human-check.js`, `lib/analytics.js` (`trackEvent`) and `lib/counted-visit.js`, extended or called; no new module.
Existing solution: Cloudflare's docs advise running the check early so the token is ready at the send; PostHog, already in the site, does the measuring.

## Big sites

Cloudflare's guidance is to run the check before the send. Speed for real visitors is measured in the field and read at the 75th percentile, as Google does for Core Web Vitals.

## Real data

On the live site, 31/12/2026: form and chat were answered 200 with a token; about 10 s from the first character to the answer in an automated tab. This change itself is measured there after the release.

## Tests

`HumanCheck.test.js`: every form that starts the check on typing also starts it on entering a field, or on a press in the five that focus by themselves; the wait is sent with its form and result, and not on visits that are not counted. Taking the focus start off one form turned the first test red.

Not checked: the real wait with this code. It is read from `human_check_wait` after the release.

Skills: none fit — no text, layout or visual change; one event handler per form and one analytics event
Cold read: n/a — no Hebrew changed
Copy approved: n/a — no new text
Privacy: no new recipient; the same Cloudflare check starts a few seconds sooner, when a field is entered. The new event holds a form name, a result and a duration, no personal detail, and only with full consent
Terms: no change
Cookies: no change
Guides: no change
Outreach: no change
FAQ: no change
Announced: n/a — nothing new to use, a send is only quicker
Business types: n/a — the same for every business type
Screen order: n/a — no part of any screen is added, moved or removed
Screens: n/a — no visible change
By hand: one `onFocus` or `onPointerDown` per form, each with its own form name
Prevents: the test that fails when a form starts the check on typing and not on entering a field
Siblings: `startHumanCheck\(` found 18 places, changed 17; the business sign-up starts by step, not by field, and stays
Fix proof: n/a — an improvement, not a bug fix
Self-check: read the diff form by form; nothing is drawn when a field is entered; the forms' tests pass
Reviewer: Sonnet ×1, fresh reviewer on head f793a7640: nothing that breaks a send, 4 findings, all fixed: the report and category windows started the check on opening; the footer button and the waitlist's × started it; two docs lines
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/pull/PR_NUMBER (replace with the artifact link of the PR screenshots comment; nothing visible changes)
Screenshot pages: /register/producer /register /contact /forgot-password /recommend
Labels: none

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2bXSyG3uzV3HyTxAPE
