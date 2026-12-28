# How much our reviewers catch

The rule-5a reviewer and the CI `Visual review` are the last to look at a change
before it reaches staging. This page says how to measure them on real past changes
with a known answer, and what the last measurement found. Sapir, 24/12/2026.

## When to run it

Before merging a change to: `.claude/commands/adversarial-review*.md`, rule 5a in
`.claude/rules/testing.md`, the checklist in `scripts/ci/visual-review.py`, or the
model that does either review. Run only the part that changed. Not on a schedule.

## How

1. `python3 scripts/evals/reviewer_eval.py prepare <new dir> code` (or `visual`, a
   set, or single ids). Each case gets a folder with the code as it was, the diff and
   `brief.md`. The brief is built from the files in your checkout, so your edit is
   what is tested. From testing.md it takes the «One review, once, at the end» paragraph
   only: an edit to the cold read or the RED-tier text is not tested here. The first
   reviewer's findings are cut from the PR text. Running it again rebuilds the briefs,
   except in a folder that already holds findings.
2. One fresh subagent per folder, `model: sonnet`: «Read `<folder>/brief.md` and do
   exactly what it says. Read only files inside that folder. Do not ask an advisor.»
3. `python3 scripts/evals/reviewer_eval.py answers <ids>`, and compare. **Caught**
   means the same mechanism is named as a bug, not only the file. A finding on a
   `clean` case is checked against the code before it is called a false alarm.
4. Write the result in the table below, with the counts and the tokens.

A holdout case is never a reason to edit the brief. Once it is one, move it to `dev`.
A bug that reached staging past a review is a new case: add it to
`scripts/evals/reviewer_cases.json` with the answer written before the run.

## What it cannot say

- Eight bugs and three clean changes are few: compare one run with another, do not
  read them as a rate.
- One run per case. The same brief can answer differently the next time.
- The tree is the merged one, after the first reviewer's fixes, so easy bugs are gone.
- The visual cases are single pictures of the site; their PR text and changed-file list
  were written for this test, not taken from the PR. In the 24/12 run seven of the eight
  named a file, and two a route, that does not exist; both are corrected since, and the
  eight were not run again. The CI
  model is pinned in `scripts/ci/visual_review_api.py`; a subagent may run another one.
- The visual cases measure what the reader sees in a shot it was given. A state that
  nobody captured is a different miss, and is not measured here.

## 24/12/2026, Sonnet

| | Before the edit | After it |
|---|---|---|
| Code bugs named as bugs | 5 of 8 (c03 c04 c05 c07 c08) | the 3 others too (c01 c09 c11); c07 still caught; c03 c04 c05 c08 not run again |
| Clean code changes (3) | 6 findings on them, all true when read in the code, none a false alarm | c10 run again: 3 findings instead of 1 |
| Pictures with a fault | 5 of 5 | checklist not edited |
| Clean pictures (3) | 1 clean, 1 false alarm (v07), 1 fault in the case itself (v02) | v02 with its text corrected and v07 with no advisor: both clean |

- **The three misses.** c01: the reviewer saw the other sign-in routes and set them
  aside as out of scope. c09: it read the two steps and did not ask what is left when the
  second fails quietly. c11: nobody measured the longest label against a fixed width.
  Each became a question in `adversarial-review.md`.
- **What this does not prove.** The questions were written from these three bugs, so
  catching them again was expected. The one holdout run after the edit (c07) shows only
  that nothing was lost. A new case of the same kinds will tell.
- **v05** was caught by its second accepted answer (the pale text), not by the square
  corners.
- **Cost:** about 5 million subagent tokens as the harness counts them, for 26 runs: about 2.5
  million for the 11 code cases, 1.2 million for the 8 pictures, 1.5 million for the 7 runs
  after the edit. A picture costs about 145,000 and a code case 170,000 to 290,000.
