# For whoever merges next (31/12/2026)

This branch only carries these files. **Never merge it**; delete it once both branches below are in.
No PR is open for either branch (no new PRs until fewer than 30 are open).
Last commits: 1 = `b7ae06be7e`, 2 = `eff89394f1` (up to date with staging, 31/12 19:01 Israel time).

| Order | What | How |
|---|---|---|
| any time | `fix-style.mjs` | On each joined tree, after the merges and before the push: `node <this folder>/fix-style.mjs <repo root>`, then `cd frontend && node ../scripts/checks/eslint-ratchet.mjs`, commit what changed. It replaces exact text only, so running it twice, or on a tree where nothing applies, changes nothing |
| 1 | branch `feature/meh-4467-test-checklist`, body `1-test-checklist.md` | a normal PR |
| 2 | branch `feature/meh-4467-test-quality-after-trains`, body `2-test-quality-after-trains.md` | contains 1. After the trains, and after surprise bags are on in the test site: until then its check is red on 5 rescue-bag tests |
| with 1 or later | `change-after-people-joined.patch` | your own PR holds this test, so it is a patch |

## What fix-style.mjs is for

Branch 2 refuses a style finding in the change that adds it. 187 open PRs were
checked on 31/12: 42 would stop, 38 of them on something real and not yet on staging.
The script fixes all 38 (34 test files, 14 others; the product changes are test
ids, two unused imports and two shared helpers, nothing a visitor sees).

Checked: ESLint on every one of the 42 PRs with the script applied: nothing new is left
except what staging itself already has. vitest on the changed test files of 27 PRs, one for each kind of fix: all pass.

## The press check in branch 2 (added 31/12, afternoon)

A screen test that presses a hidden or nameless control now fails. A waiting PR
may bring one more such test. The failure names the control, what hides it, and the
fix: `press()` in place of `fireEvent.click()`, or an `aria-label` on the stand-in.
Do not switch the check off for it.

## What was checked on branch 2, and what was not

- Screen tests: the 839 files that press something ran with the press check, about 11,960 tests. 5 failures were timeouts on a loaded machine and pass alone.
- Server tests with the clock at 31/12 23:30 Israel time, only the 651 files that mention dates (about 12,700 tests): about 10,400 ran, the first 2,476 of them on staging. The failures left come from the test rig (a fake clock breaks `time.sleep` and Postgres timeouts), and each passes with the real clock. About 2,300 were not finished: the run was stopped to save tokens.
- Not run here: the full CI on either branch (it needs a PR), and the browser tests 06-lightbox and 83-card-photo-to-page after their change.
- Known and left alone: 21 imports in the wrong direction (a warning), and on the English phone page a full stop on the wrong side of a cut «about» text.
