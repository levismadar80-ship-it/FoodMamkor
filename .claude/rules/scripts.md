# Scripts for recurring steps — run the script, not the steps

A step a thread does again and again (open a PR, read CI, run the tests a
change touches, sync with staging, edit many files the same way) has a script
here. A thread runs it instead of doing the step by hand. Sapir, 16/12/2026:
«למה אתה לא משתמש בסקריפט כדי לקצר תהליכים?»

Why: every hand step is a tool call whose output the model reads in full. A
script does the same work in one call and prints only what matters (a
failure, a count, a link). Anthropic's Claude Code guidance is the same: give
the agent the commands it should run, and keep repeated workflows as files in
the repo (code.claude.com/docs/en/best-practices). Industry calls the shared
set a «golden path» (Spotify engineering blog, 2020).

## The index

| Step | Script | What it prints |
|---|---|---|
| Read a PR's CI | `bash scripts/ci/pr-ci-summary.sh <pr>` | one line of counts, each failed check with up to 25 error lines from its log, NOTE lines for older failed runs; exit 0 green, 1 failed, 2 running or cancelled, 3 could not read all checks |
| Run the tests a change can affect | `python scripts/test_related.py` | the vitest / pytest run for the changed files only (testing.md, MEH-4453) |
| Sync the branch with staging before a push | `bash scripts/merge-staging.sh` | the merge, with message JSON and `openapi.json` conflicts settled (workflow rule 25) |
| Run every repo guard locally | `bash scripts/checks/run-all.sh` | each guard's verdict, the same as CI's «Repo guards» |
| Check the frontend calls real routes | `python scripts/check_api_contract.py` | mismatches and orphans (testing.md) |
| Change the same thing in more than 5 files | a codemod in `scripts/codemods/` | the files changed and the ones it could not change (STANDING_RULES, PR #6658) |
| Check a page sweep covered every route | `node scripts/qa/sweep-coverage.mjs <list>` | routes with no URL and no skip reason |

## The rules

- **Look here first.** Before a recurring step, find its row. A row exists →
  run the script. Do not re-derive its commands from memory.
- **Read CI once per round, with the script.** At the time CI is expected to
  finish, run `scripts/ci/pr-ci-summary.sh` once. Do not read raw job logs
  unless the script printed no error lines for a failed check. Threads do not
  subscribe to PR activity (bot comments cost tokens); they schedule one check.
- **The third time, write the script.** A step a thread did by hand for the
  third time (in this thread or one it knows of) becomes a script in the same
  PR or the next, with a row in this table. One-off work stays in the
  scratchpad (rule 42).
- **A script is safe to run twice.** It checks the state before it acts and
  says «already done» instead of failing or acting again. It prints a short
  summary, not raw output, and its header says what it does and why.
- **A new script gets a row here in the same PR.** No guard checks that the
  table is complete; the rule-5a reviewer asks.
