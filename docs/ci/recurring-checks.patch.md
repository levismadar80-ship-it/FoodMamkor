# Patch — new workflow `recurring-checks.yml`: recurring checks as code, not Claude scheduled tasks

> Prepared 16/12/2026 in the thread «בדיקה שבועית על בתי עסק חיים». Sapir chose
> «כן, כל ארבעת השלבים» on the proposal in `docs/ops/recurring-checks.md`
> (workflow rule 49). The sandbox cannot write `.github/workflows/**`, so the
> Chrome keeper thread commits it through the GitHub web editor.

0. **16/12, third version (stage 4, Sapir «מאשרת את שלב 4»).** Adds the job `ai_golden`: Sunday 10:13 Israel, `scripts/ai_golden/run.py --staging` with the secrets the E2E workflows already use (no new secret); an issue only when a case fails. Second version (`5a6b4817…`, keeper commit 2ac87001) verified.
0. **16/12, second version.** The first version (sha256 `8abffc8b…`) was committed
   by the keeper (9199e03c) and verified byte for byte. This version only pins every job to
   `ubuntu-latest`, so the checks keep running when the repo goes private and Sapir's PC
   (the private-mode runner) is asleep: about 25 GitHub minutes a month of the 2,000 included.
   Replace the whole file again.
1. **New file** `.github/workflows/recurring-checks.yml` = [`recurring-checks.yml`](./recurring-checks.yml)
   byte for byte. sha256 of the prepared file: `81958dff7114fcdfc686cf8553f3e2deae97e881d3f1b70f12bf5353f173fdb2`.
2. **Same PR, after the paste:** a `docs/ci/catalog.tsv` row for the file
   (`python scripts/ci/ci_catalog.py` regenerates `docs/CI_CATALOG.md`),
   `UPDATE_JOBS_MAP=1 pytest tests/test_meh3599_jobs_map.py` for `docs/JOBS.md`,
   rows in `docs/ops/recurring-checks.md` (weekly maintenance, monthly MCP,
   reminders) set to «GitHub, פעילה», and this register row moved to `applied`.
3. **First run by hand:** Actions → Recurring checks → Run workflow, `job=weekly`.
   Read the issue it opens (if any). A guard that fails only because a schedule
   event has no PR body is a false finding: fix the guard to skip non-PR events
   in the same PR.

## What it does

| Job | When (UTC) | Opens an issue when |
|---|---|---|
| weekly | Mon 04:40 | `scripts/checks/run-all.sh` prints WARN or FAIL, or `scripts/ops/recurring_checks_drift.py` finds a scheduled workflow with no register row |
| monthly | 1st, 06:23 | always: the monthly AI-checks reminder; plus one for a new major `mcp` SDK or a PyPI read that failed (`scripts/ops/mcp_version_check.py`) |
| quarterly | 2 Jan/Apr/Jul/Oct, 07:23 | always: privacy, terms and accessibility reminder |

Issues, not Linear cards: the Linear free plan's issue limit was reached (a
create failed on 16/12/2026). One open issue per title; a repeat adds a comment.
Free while the repo is public; in private mode it runs on the self-hosted runner.
