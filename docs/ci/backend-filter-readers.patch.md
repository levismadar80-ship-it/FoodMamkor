# backend-filter-readers — run pytest when a file it reads changes (MEH-4467)

State: **pending**. `.github/**` is denied to agent sessions; the Chrome keeper (or Sapir) applies it on a branch cut from staging and the PR moves the register row to `applied`.

## Why
On 18/12 staging went red on pytest: #6758 removed axios from `frontend/package.json`, but `docs/privacy/code-markers.tsv` still had the row `npm:axios`, and `tests/test_privacy_recipients.py::test_the_real_ledgers_hold` fails on that. #6758 changed no file under `backend/` or `tests/`, so the paths filter set `backend` to false, pytest was skipped, `CI gate` was green, and the batch that merged it (#6799) had the same diff. About 13 open PRs then failed the same shard until #6812 deleted the row (measured from the failing log of job 155049303043).

The filter lists where tests live, not what tests read. Three pytest files read paths outside `backend/` and `tests/`:
- `tests/test_privacy_recipients.py` reads `frontend/package.json` and `docs/privacy/*`
- `tests/test_privacy_column_ledger.py` reads `docs/privacy/*`
- `tests/test_db_schema_doc.py` reads `docs/DB_SCHEMA.md`

## What changes
Two edits in `.github/workflows/pr-checks.yml`, both in the `changes` job:

1. Three paths and a comment are added to the `backend` filter (`frontend/package.json`, `docs/privacy/**`, `docs/DB_SCHEMA.md`). This closes the three known readers.
2. A Mergify batch PR (`head_ref` starts with `mergify/merge-queue/`) runs every frontend and backend leg whatever the filter says. The batch is the last gate before staging, and the filter cannot know every file a test reads: measured 18/12, 108 of 992 pytest files read a path outside `backend/` and `tests/` (mostly `frontend/messages/he.json`, `scripts/**`, `frontend/app|lib`), and about 35 vitest files read backend or docs files. The outputs `frontend` and `backend` and the reuse step's `FE` / `BE` are set to `'true'` for a batch.

### Cost, and the off switch
- Public repo: free. One batch adds about 30 runner-minutes of pytest and vitest; batch wall time does not grow, because the batch E2E takes about 74 minutes.
- **Private repo (planned) with the Actions budget at $0:** the batch then runs on the self-hosted runner in private mode (testing.md «Two CI modes»), so the cost is about 30 more minutes of that one runner per batch, not paid minutes. If that is too slow, set the repository variable `BATCH_FULL_TESTS` to `off` (Settings > Secrets and variables > Actions > Variables): the batch falls back to the paths filter, exactly as before this patch. No code change is needed to switch it off or on.

## Apply
`git apply docs/ci/backend-filter-readers.diff` on a branch cut from staging (the file is next to this one), then delete the `.diff` and set this note's State line to `applied` in the same PR. Check: the sha256 of `.github/workflows/pr-checks.yml` after applying must be `162e33b8dc4aea7b6102160bfa6a1c5bc46ed9ae10b9ce0b37633361c29d8cc5` (re-measured 18/12 against staging 3923a90, after #6634 changed that file; valid only while staging's copy of that file is unchanged; re-check with `git apply --check`).

## Not covered, on purpose
A pytest that reads another path in future will skip the same way. The durable form is a test that fails when a pytest reads a path the filter does not list (`tests/test_paths_filter_readers.py`); that and its vitest twin are follow-up PRs, because they need a record of every test's file reads and a self-test against these known readers. Until then the batch run in edit 2 is what catches a reader the filter does not list.
