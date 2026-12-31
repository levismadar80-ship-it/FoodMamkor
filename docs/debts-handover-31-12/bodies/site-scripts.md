<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWa8Fzc91BjNeiCVNLyLnL25t)_

## Summary

- The email check no longer freezes the page on a long pasted text. The pattern went over the text again from every point: 100,000 characters took 13.7 seconds, now under a millisecond. It answers exactly the same for every address.
- The contact form and the registration button had their own copies of the check; both now use `lib/validators.js`, and `one-owner-per-job` fails a new copy.
- The story card cuts its last word without a pattern of that kind. That one was not a reachable freeze (names are at most 50 characters); it leaves the list of suspicious patterns.

## Type

- [ ] Feature
- [x] Bug fix
- [ ] Docs / config only (skip mobile testing)
- [ ] Hotfix (direct to `main` — back-merge to `staging` immediately after)

## Bug fix

Cause: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` lets the dot be part of both sides, so a text with many dots and no match is tried from every dot. The new check looks for one `@` and then for a dot inside the part after it: one pass.

Fix proof: PROVEN at b4f6e6e1a - 1 test(s) fail without the fix: validateEmail answers at once on a long hostile text
Prevents: job `email-shape` in `scripts/checks/one-owner-per-job.json` (a new copy fails Repo guards), the lower `sonarjs/super-linear-regex` count in the ESLint ratchet, and `EmailShape.test.js` with a long hostile text.
Siblings: `scripts/pr/variant-hunt.py` found 6, fixed 2, left 4: three are server patterns behind a length limit or with another job, one is the owner itself. Wider: all 551 patterns of the site were run through the `recheck` checker; only the email pattern (3 copies) could freeze on a text a person can type. `GLUTEN_FREE_MENTION` (1.5 ms at 2,000 characters) and the `CODE` pattern of nav-links (at most 4.8 ms at its 300-character limit) stay. The other flagged ones are in test files, on fixed text.

Old against new: 488,281 generated texts, and 6.7 million more by the reviewer: 0 different answers.

## Reuse

Reuse: `validateEmail` in `frontend/lib/validators.js`, instead of the two copies.
New tests: no existing file measures time on a hostile text; it catches a pattern of this kind coming back to the email check.

Existing solution: `recheck` (one local run, not added to the repo); the check itself stays ours, as an email package would change which addresses pass.
Business types: not relevant, the same answer for every address.
Announced: no, nothing changes on the screen.
Big sites: n/a — nothing on the screen changes
Real data: n/a — the same answer for every text: 488,281 generated ones compared with the old check, 0 differences
Skills: simplify

Reviewer: Sonnet, fresh, blind to the author's explanation: the same root cause, no blocking fault, 0 different answers in 6.7 million texts.
Screenshots: no visual change is meant; the link from the `PR screenshots` comment goes here when CI has run
Self-check: read the diff of every component; only the call that tests the address changed, and the way the story card finds its last word

## Self-checks by the session (required before marking Ready for Review)

- [x] The rule-5a fresh reviewer ran on the diff — every finding fixed or answered. It found no blocking fault and the same root cause; it corrected the claim about the story card. Known gap: the new job row sees the two forms that existed, not every way to write an email pattern.
- [x] 53 related test files, 707 tests passed locally.
- [x] No existing screen, text or shared component changed.

## Database Checklist

- [x] PR does **not** touch `backend/app/models/*.py`

May conflict with #8232: `RegistrationCta.jsx`, `one-owner-per-job.json`, `eslint-ratchet-baseline.tsv` (keep staging's file and remove the rows of `validators.js`, `ContactClient.jsx`, `RegistrationCta.jsx` and `StoryCardCanvas.jsx`).

Refs MEH-4467
Remaining: the scripted clean-up of the site and its tests, and the documents nobody links, in two later PRs

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2XqZ2aZCj31SNMSST4
