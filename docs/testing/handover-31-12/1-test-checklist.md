<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaXnHzXU44L5AKf74Ly3EyUr)_

Title: test: one checklist for every test, stable business ids, and thirteen weak checks fixed (MEH-4467)

## Summary

- `docs/testing/checklist.md`: 16 questions for a good test, each with the check that holds it or «the reviewer».
- `test-honesty` also fails a new test whose assert cannot fail, that accepts a success and a refusal alike, or that reads the date while the file is imported.
- Nine server tests took a refusal for a success; each now names the one answer the server gives.
- Every fresh test database gets the same business ids, so a failure can be repeated.
- A sign-up stopped by the limit says to wait a few minutes. It said «connection error, try again» before. The sentence existed already.

## Type

- [ ] Feature
- [x] Bug fix
- [ ] Docs / config only (skip mobile testing)
- [ ] Hotfix

## Bug fix

Fix proof: by hand: `SubmitRefusal.test.js` is red without the change in `submit-refusal.js`
Prevents: `SubmitRefusal.test.js` holds the sentence for 429
Siblings: about 140 places show a general sentence on a 429 answer; none of them says something wrong, left as they are

## Reuse

Reuse: `formErrorMessage`, the shared words for a refused form
New tests: `SubmitRefusal.test.js` — no file covered `submit-refusal.js` — the sixth sign-up from one mailbox was told to try again at once

Skills: simplify; hebrew-content-writer not run — no new Hebrew string
Reviewer: not needed — no change to money, sign-in, permissions, privacy, uploads or stored data

Refs MEH-4467

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2ZJLdTwKEGLd29D6D5
