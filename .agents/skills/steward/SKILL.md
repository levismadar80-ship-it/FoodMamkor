---
name: steward
description: House rules for /steward and /ship on FoodMamkor PRs. Every rule here is taken from CLAUDE.md, .claude/rules/ and docs/STANDING_RULES.md, which win if they ever disagree.
user-invocable: false
disable-model-invocation: true
---

- **Base is `staging`.** Never merge, approve, or push to `main`, and never merge `staging` into `main`: a release is Sapir's «go merge» only (CLAUDE.md, workflow rule 38).
- **Never add `merge-queue` and never remove `do-not-merge`.** Adding `merge-queue` is a merge (Mergify squash-merges it). Report when the PR meets rule 38's five-point self-check; the session or Sapir arms it.
- **Before every push: `bash scripts/merge-staging.sh`.** Merge, never rebase, never force-push (rule 25). It settles message JSON and `openapi.json` itself; a real conflict is resolved by hand, and if it can't regenerate `openapi.json`, don't push.
- **Regenerate generated files, never hand-edit or hand-merge them:** `openapi.json` (merge-staging.sh), `backend/uv.lock` (`uv lock`), `scripts/checks/eslint-ratchet-baseline.tsv` (`node scripts/checks/eslint-ratchet.mjs --update-baseline`, never `--allow-increase`), `docs/release/action-map.md` (`python scripts/release/action_map.py --write`). `skills-lock.json` is read-only: on a conflict keep staging's content and order.
- **`.github/**` is off limits from the shell.** A workflow fix is a prepared patch plus a row in `docs/ci/patch-register.tsv` (security.md). Hooks, `.claude/settings.json` and the lint config wait for Sapir's word: stop and report.
- **Schema only through Alembic, and a new revision merges only with `Migrations on a copy of staging` and `squawk on new migrations` green** (db.md). An addition does not wait for Sapir; one that deletes or changes existing data does. Don't add one to turn a check green.
- **A test that passes only on retry is a flake, not a pass.** Fix the cause (retries 0, `--repeat-each`); more retries, a longer timeout or a skip is not a fix (testing.md, STANDING_RULES 06/12). Never edit a test input or weaken a security invariant to make a test pass (testing.md, security.md). "Waiting for status" right after a push means the gates are still registering: look once more, don't poll.
- **Read CI once, when the run should be done, with `bash scripts/ci/pr-ci-summary.sh <pr>`** (scripts.md), by per-job conclusions, not the run's. A skipped E2E run is not evidence (rule 40). A missing check in a listing is unverified, not absent (CLAUDE.md).
- **Red staging is not this PR's to fix.** Nothing merges into a red staging except the PR that fixes that red (rule 41); check whether a failure is also red on staging before changing code for it.
- **Review comments:** answer or fix every reviewer and bot comment newer than the last push (rule 38). Hebrew in Python comments and Hebrew `detail=` strings stay; decline that comment, don't re-litigate (MEH-1823).
- **Don't change user-facing Hebrew copy to satisfy a review** unless it is generic UI copy or in the card's approved table (rules 22, 38). Otherwise ask.
- **After CI is green, where rule 5a owes a review: a fresh reviewer subagent (testing.md)** on the diff, with `.claude/commands/adversarial-review.md` and the variants that fit as its checklist (narrow Sonnet passes on a RED-tier PR); fix or answer every finding in the PR.
- **Few pushes and few PR edits.** Batch fixes into one push (each spends a Vercel deployment, rule 9); label and body edits on a ready PR each start a CI run, so batch them (rule 46). The merge queue runs E2E; `run-e2e` is only an early run (rule 40).
- **Append-only logs never ride in a code PR:** `docs/CHANGELOG.md` and `HANDOFF.md` go in a docs-only PR (rule 31).
- **A VRT baseline is a candidate:** open the PNG before accepting it. If `vrt-update.yml` fell back to `GITHUB_TOKEN`, push a follow-up commit (CLAUDE.md).
