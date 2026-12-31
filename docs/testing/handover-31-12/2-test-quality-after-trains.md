<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaXnHzXU44L5AKf74Ly3EyUr)_

Title: ci: a test that never runs turns the run red, and 90 tests that never ran now run (MEH-4467)

## Summary

- 17 browser tests, 7 server tests and 66 tests of our own scripts had not run in any CI run that was read (20–31/12). They run now.
- A test that no device ran, for a reason that is not on `scripts/ci/e2e-may-not-run.tsv`, turns the E2E gate red. `test-location-guard` asks the same of the tests in `scripts/`.
- The server tests run once a night in random order (`pytest-random-order.yml`).
- The summary page of a run groups its failures by shared error text, and a pull-request run stops after 15 failures: past that it is one shared cause, and the rest only holds the queue.
- A style finding is refused in the change that adds it, at once. Until now only the total was compared, so two changes were green alone and red together: 41 of the 43 style failures of 20–31/12 were on joined branches.
- Once a week (Monday, 01:37 in Israel) 40 small faults are planted in code of the last 8 days, to see that a test notices each; one that is missed opens an issue. The first trials found seven faults with no test, and they have one now.
- A screen test that presses a control which is hidden or has no name fails (`__tests__/helpers/press-by-name.js`). It found about 150 such presses in 48 files, all of them faults of the test: the part was closed, or a stand-in had no name. They are fixed: `press()` opens the part with the page's own button first, so that button is tested too.
- `@testing-library/user-event` (tests only, MIT) is added; Sapir approved it on 31/12. The lockfile's other lines are flags that npm rewrites itself; no version changed.
- Two photo tests tap only once React runs the button (06-lightbox, 83-card-photo-to-page).
- Three small faults of the site that the revived tests found: the footer flashed between sign-up steps (layout shift 0.102 at 1440x900), and Hebrew reviews and cut text on the English pages.

**Order:** after `feature/meh-4467-test-checklist` (this branch contains it) and after the change that turns on surprise bags in the test site. Until that one is in, the new check is red on the five rescue-bag tests (93-*, 99-*).

## Type

- [ ] Feature
- [x] Bug fix
- [ ] Docs / config only (skip mobile testing)
- [ ] Hotfix

## Bug fix

Fix proof: by hand: 22-register-personas P1 failed 5 of 8 runs on the footer flash, 8 of 8 passed with the layout effect
Prevents: 22-register-personas now runs in CI, and the never-ran check keeps it running
Siblings: every scroll to the top in app, components, hooks and lib read: one more ran after the paint (`ui/DoneMessage.jsx`), fixed here with a test; the order page already used a layout effect; the rest run on a tap

## Reuse

Reuse: `stripAnsi` of flaky-to-linear, the seeded demo businesses, `authedContext`
New tests: `PressByName.test.jsx`, `e2e-never-ran.test.mjs`, `e2e-failure-causes.test.mjs`, `test_meh4467_pytest_never_ran.py` — each covers a new script — a test skipped in every run stayed unseen for six months

Shown-failing: the press check failed 77 tests before the fixes; each of the four new screen tests fails with its fault planted; on a desktop-only run, `e2e-never-ran.mjs` exits 1 and names the tests that waited for a password; with the nightly step taken out, `test-location-guard.sh` names the files
Skills: simplify
Guardrail change: adds only. `continue-on-error: true` in e2e.yml is on the step that writes the summary of causes, never on a check
Reviewer: not needed — no change to money, sign-in, permissions, privacy, uploads or stored data

Refs MEH-4467

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2ZJLdTwKEGLd29D6D5
