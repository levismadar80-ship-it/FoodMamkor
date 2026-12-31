<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaA786JY753g9FohRxZ2kh5W)_

## Summary

Every window of the site (a dialog, a sheet, a question before a delete) is opened every night, on a phone and on a computer. A picture of a page shows none of its windows, so until now a bad one was seen by nobody. Sapir approved the plan on 30/12/2026.

- `frontend/e2e/window-list.ts` lists every window: who opens it, what is pressed, and what proves that it is the right one.
- The nightly job «Every form» opens each one on the example site, never the live one, measures it, takes its picture for the gallery and closes it. Nothing is saved. A window that does not open, or that loses the keyboard focus when it closes, fails the job.
- `WindowListCoverage.test.js` fails a PR that adds a window without a line in the list.
- `backend/scripts/example_windows.py` adds the example rows that a window needs before it opens. It refuses any database that is not local.

Opening them all found faults, fixed here: radio rows too small for a finger, menus that did not say whose they are, a refusal and a cancellation that looked like an approval (now red), fields stuck together, focus lost when one question replaced another, a photo counter that could not be read over a light photo, and three buttons that did not follow the button rules. «קודי איסוף» in the owner's group buys had two arrows side by side since the waiting changes were joined; one is left.

`97-every-form` had three wrong steps of its own, fixed here: it picked the 10th of next month as a pickup day, which on the last days of a month is before the example group's deadline; it looked for the note to the business on the customer's page; and it asked for more units than the group had left.

## Type

- [x] Feature
- [ ] Bug fix
- [ ] Docs / config only (skip mobile testing)
- [ ] Hotfix (direct to `main` — back-merge to `staging` immediately after)

## Reuse

Reuse: the steps of `97-every-form` moved to `_open-steps.ts` and are shared; the gallery config, `screenChecks`, `Dialog` with `fallbackFocus` and `ActionRow` are the existing ones
New tests: `WindowListCoverage.test.js` (a window without a line), `103-every-window.spec.ts` (the check itself, on small pages made for it), `test_example_windows.py` (the example rows), and cases in `PhotoCoachUpload` and `SignupCountField`
Removed tests: n/a
Guardrail change: none; `ButtonRowGuard.test.js` lost one exception (`PersonalMatchSheet.jsx` follows the rule now), so it is stricter
Existing solution: Playwright, already here; Storybook joins after #8465
Prevents: `WindowListCoverage.test.js` on every PR, and the nightly run
Siblings: looked at every file that draws a window; the test counts them and fails on a missing one; left 0
Script: n/a
Skills: simplify, screenshot-review, business-type-check, critique, polish
Business types: T1–T10: the owner's windows are the same for every type; no gap found
Announced: n/a — a check, and small fixes in windows
Cold read: n/a — no new sentence; two hints say «לדוגמה:» instead of ending in «…», and the product delete question uses the words of every other delete
Copy approved: routine interface wording (Sapir 9/12)
Privacy: n/a — example rows only; no data is collected, kept or sent differently
Terms: n/a — the order window keeps the same three sentences and links, in fewer rows
Cookies: n/a — no cookie changed
Reviewer: not needed — no money rule, sign-in, privacy or stored data changes; in the billing and order windows only the spacing and a button colour changed
Guides: n/a — no guide describes these windows
FAQ: n/a — no answer mentions them
Outreach: n/a — nothing the outreach text describes changed
First frame: n/a — nothing is drawn later than before
Real data: n/a — the example site only
Big sites: n/a — a check

## Fix proof

Double arrow: the new case in `GroupBuyPickupList.test.jsx` counts one arrow in the open button.

## Screenshots

The nightly run puts a picture of every window in the gallery. None is committed (MEH-3534).

## Screenshot review

All windows on a phone and a computer were looked at on contact sheets, 31/12/2026, on group 3 with this change: titles, button order and colours, nothing cut. One fault, the double arrow, fixed.

## States

Windows are opened with one example row each. The states inside a window (none, one, many) stay with Storybook, after #8465.

Refs MEH-4467
Remaining: the card holds the design work of all threads and stays open.

## Builder model

- [x] Every commit in this PR carries a `Builder-Model:` trailer

## Self-checks by the session (required before marking Ready for Review)

- [x] Used an existing shared component where one fits
- [x] Docs updated: `docs/ops/recurring-checks.md`, `docs/rules-notes/frontend-e2e.md`, `frontend/e2e/CLAUDE.md`
- [ ] CHANGELOG.md and HANDOFF.md: in a separate docs-only PR (rule 31)

## Automated checks

Run locally on group 3 with this change, 31/12/2026: the numbers are in the handover README. Not yet run in GitHub.

## Database Checklist

- [x] PR does **not** touch `backend/app/models/*.py`

## File preservation check

- [x] Moved, not removed: the steps of `_form-check.ts` to `_open-steps.ts`, `signedIn` and `addressOf` of `97-every-form.spec.ts` to `_listed-entry.ts`

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2bdeJ4aNTs6xoByXvQ
