# Mutation testing — the money-and-permissions set (MEH-3295)

> Follows the auth.py-only pilot in [mutation-testing-pilot.md](./mutation-testing-pilot.md) (MEH-558).
> Rules: [.claude/rules/testing.md](../../.claude/rules/testing.md) «Tests that pass for the wrong reason».

## What it answers

A test suite can be green and still miss a broken line. Mutation testing
breaks one line at a time (flips `!=` to `==`, `+` to `-`, a constant to
`None`) and runs the tests. A change the tests do not notice — a **surviving
mutant** — is a line no test really checks.

## How to run

```bash
# once per machine
service postgresql start
createdb mehamakor_mutation          # its own database, see below
cd backend && uv sync --dev && cd ..

bash scripts/mutation/run.sh --changed  # a PR: only what it changed
bash scripts/mutation/run.sh         # whole set, 4 workers
bash scripts/mutation/run.sh --resume  # go on after a stopped run
bash scripts/mutation/run.sh --report  # re-read the last run
```

What is mutated and which tests run: `[tool.mutmut]` in `backend/pyproject.toml`
(`only_mutate`, `pytest_add_cli_args_test_selection`).

## Reading the output

```
file | mutants | killed | survived | no tests | timeout | score
NEW SURVIVOR: app/x.py::fn: <old line> => <mutated line>
```

- **score** = killed / (killed + survived + no tests).
- **no tests** = no selected test even runs that function. Treated as a survivor.
- **NEW SURVIVOR** = not explained in `backend/mutation-survivors.txt`. Exit 1.
- **MUTATION VOID** / exit 2 = the runner did not run; no number means anything.
- The fingerprint names the changed line, not mutmut's mutant number, so it
  survives unrelated edits.

## What to do with a survivor

1. Write a test that fails on the mutated line and passes on the real one.
2. Only if no test could tell them apart (an equivalent mutant), add the
   fingerprint to `backend/mutation-survivors.txt` with `  ## <why>`.

## Results

| Run | auth.py | limits | pricing | billing_ledger | billing_summary | capabilities |
|---|---|---|---|---|---|---|
| 15/11 (first, before the copy fix) | 72.7% (123 no tests) | 100% | 100% | not measured | not measured | not measured |
| 18/11 (after the link-token tests) | 100% (467) | 100% (12) | 100% (39) | 100% (287) | 98.5% (5 no tests in `Month.current`) | 100% (96) |
| 18/11 (after the `Month.current` test, 37 min) | 100% (467) | 100% (12) | 100% (39) | 100% (287) | 100% (342) | 100% (96) |

22/12/2026, full run on staging `4eda099dc`: 1,668 mutants, 1,580 killed, 88
survivors, all explained, 0 new. auth 95.1%, limits 100%, pricing 94.9%,
billing_ledger 91.9%, billing_summary 95.1%, capabilities 96.0%,
group_buy_pricing 96.0%, prepay_refunds 97.1%.

What the runs found:

- **The review-invite and owner-claim link tokens had no direct test** — all
  123 "no tests" mutants in `auth.py`, e.g. the scope check `!=` → `==` and
  the expiry `+` → `-`. Killed by `tests/test_meh3295_auth_tokens.py`.
- **`Month.current()` in billing had no test.** Killed by
  `tests/test_meh3295_properties.py::test_the_current_billing_month_is_the_israel_month`.

## Traps (each one cost a run)

- **mutmut runs nothing itself (MEH-4448, 08/12).** mutmut forks each mutant
  from one warm pytest process: children share one database (one child's
  per-test TRUNCATE wipes another's rows), and a fork of a process with open
  connections and threads can deadlock (CPython issue 40379) with no
  per-mutant timeout to end it. Three runs hung for tens of minutes on 08/12.
  So `run.sh` lets mutmut only generate the mutants and the stats, and
  `scripts/mutation/drive.py` runs each mutant in a fresh pytest subprocess,
  4 at a time, one database each, with a timeout. `--resume` (and
  `MUTATION_BUDGET=<seconds>` for a chunk) picks up a stopped run: a cloud
  sandbox stops background processes when the thread goes quiet.
- **Its own database.** The suite drops and recreates the schema at session
  start; a pytest in another terminal on `mehamakor_test` wiped tables under a
  running mutant ("relation producers does not exist").
- **`source_paths = ["app"]`.** `backend/app/` has no `__init__.py`. With only
  the listed files copied into `mutants/`, `app.services` resolved to the real
  package and those mutants never ran: every one read "no tests".
- **Repo root on `PYTHONPATH`.** Several test files import `tests.conftest`.
- **No incremental run for new tests.** `mutmut run <names>` after adding a
  test fails with `BadTestExecutionCommandsException` (mutmut 3.8.1 passes the
  new test id without its file). Re-run the whole set.

## On a PR: what changed

The whole set takes about 2 hours on 4 cores (1,668 mutants, 22/12/2026; 2,329 on
27/12). Google makes mutants only for the lines a change touches, at review time
(*Practical Mutation Testing at Scale*, IEEE TSE 2021), and Stryker advises the
same for a PR plus a full run now and then
(https://stryker-mutator.io/docs/stryker-js/incremental/). Sapir approved that
shape on 27/12/2026: the PR's thread runs `run.sh --changed` when it touches a
listed file (`scripts/checks/mutation-guard.sh` fails without a `## Mutation`
table), and pastes the `SCOPE:` lines with it.

`scripts/mutation/changed.py` compares each listed file with its merge base on
staging and picks the mutants of every function that differs. A change outside a
function (a constant, a class attribute, an import removed or pointed elsewhere, a function removed or renamed)
brings the whole file. Mutants are still generated for the whole set, and the
selected tests run once for the map of tests to functions.

**What it does not see:** a test, or a function in another file, that the PR
weakened. Only the whole run finds that: once a month
`.github/workflows/recurring-checks.yml` (job `mutation`) re-runs the whole set
and opens a GitHub issue on a new survivor or a run that did not finish.

## A weekly sample of new code

The set above is fixed. `scripts/mutation/sample.py` covers the rest: once a
week `recurring-checks.yml` (job `mutation_sample`) plants up to 40 small
faults, one at a time, in lines that reached staging in the last 8 days, on the
server and on the site, and runs the tests related to each file. It is the way
Google uses mutation testing (faults on the lines of a change, not a score of
the whole code). A fault no test noticed opens an issue: add a test that fails
on it, or say in the issue why no user could tell. By hand:
`python3 scripts/mutation/sample.py --since "2 days ago" --backend 3 --frontend 3`.
