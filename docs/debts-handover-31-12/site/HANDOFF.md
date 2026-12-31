# Two PRs left from the site scripts (thread H closed 29/12 at Sapir's request)

Both start only after PR 8379 (feature/meh-4467-debts) is on staging. Tried on its head 2cd075022 on 29/12, 20:00 IL: all three scripts apply, 651 files, nothing left alone. Site tests, types and ESLint passed on an earlier joined copy (all-on-13bbb5bb3), not on this head.

## 1. Scripts PR, branch feature/meh-4467-site-scripts from fresh staging
Never merge the output by hand: merge staging, run again, push.
1. Copy `test-debt.mjs` to `scripts/codemods/` and add its name to the codemods row in `.claude/rules/scripts.md` (row «Move a hand-written part onto its owner»), or ScriptsIndex.test.js is red. Run with node. Commit.
2. Copy `duplicate-names.mjs`, run with node, move the copy out. Commit. It must print «left alone: 0».
3. Copy `clone-pairs.py`, run with python3, move the copy out. Commit. It must print «50 files written»; if it writes nothing, fix its pattern.
4. Baselines, only down: `duplicate-name-guard.sh --update-baseline`, `eslint-ratchet.mjs --update-baseline`, `market-hardcode-guard.sh --write-baseline` if STALE. In the clone baseline remove the STALE lines BY HAND: `clone-ratchet.sh --update-baseline` deletes the «stays:» reasons.
5. All vitest (not «related»: many tests read source files), tsc-ratchet, build, `scripts/checks/run-all.sh`.
6. Body: no change in behaviour, how proved, before/after (ESLint findings 6,894 → about 5,800, duplicate names 112 → 65), script path. One blind Sonnet review.

## 2. Docs PR, docs only, branch feature/meh-4467-orphan-docs
`docs-cleanup.py` + `docs-decisions.tsv` (its header says how), body `pr-docs-body.md`. Not run again on this head.

## After the version (after-version.md rows 7-11)
Complex functions left (OrderSheet, Input, HomeProducersGrid, RescueList, EventsClient, punch-card), 7 pairs of similar code, test rows a script can't fix (207 act, 54 cleanup, about 20 link mocks), 19 tests that load the page inside the test, long files, missing headers.
