# backend-filter-readers — run pytest when a file it reads changes (MEH-4467)

State: **pending**. `.github/**` is denied to agent sessions; the Chrome keeper (or Sapir) applies it on a branch cut from staging and the PR moves the register row to `applied`.

## Why
On 18/12 staging went red on pytest: #6758 removed axios from `frontend/package.json`, but `docs/privacy/code-markers.tsv` still had the row `npm:axios`, and `tests/test_privacy_recipients.py::test_the_real_ledgers_hold` fails on that. #6758 changed no file under `backend/` or `tests/`, so the paths filter set `backend` to false, pytest was skipped, `CI gate` was green, and the batch that merged it (#6799) had the same diff. About 13 open PRs then failed the same shard until #6812 deleted the row (measured from the failing log of job 155049303043).

The filter lists where tests live, not what tests read. Three pytest files read paths outside `backend/` and `tests/`:
- `tests/test_privacy_recipients.py` reads `frontend/package.json` and `docs/privacy/*`
- `tests/test_privacy_column_ledger.py` reads `docs/privacy/*`
- `tests/test_db_schema_doc.py` reads `docs/DB_SCHEMA.md`

## What changes
Three paths and a comment are added to the `backend` filter in `.github/workflows/pr-checks.yml`. Nothing else.

## Apply
`git apply docs/ci/backend-filter-readers.diff` on a branch cut from staging (the file is next to this one), then delete the `.diff` and this note's State line to `applied` in the same PR. Check: the sha256 of `.github/workflows/pr-checks.yml` after applying must be `eac64a3cf8b32b39dd97d40710dbd9a18646169d9d107867f4e1dc517fea9e43` (valid while staging's copy of that file equals the one this was cut from; re-check with `git apply --check`).

## Not covered, on purpose
A pytest that reads another path in future will skip the same way. The durable form is a test that fails when a pytest reads a path the filter does not list (`tests/test_paths_filter_readers.py`); that is a follow-up card, because it needs a parse of every test's file reads and a self-test against these three known readers.
