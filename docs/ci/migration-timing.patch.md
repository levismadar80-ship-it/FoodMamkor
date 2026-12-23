# Patch — new workflow `migration-timing.yml`: a PR's migrations run on a copy of staging (MEH-4458)

> **Status: applied — 23/12/2026** (ordinary PR). Prepared 08/12/2026. Changed on
> applying: the Postgres image comes from `mirror.gcr.io` like the other jobs, the setup-uv pin moved, and the workflow file itself was added to `paths`, so a change to it runs it.
> A step keeps row values out of the Postgres container log and out of the restore errors. Sapir asked for it on 08/12 in the thread
> «Prepare the site to run in another country» («ואת הדבר ששווה להעתיק בהמשך תוסיף»,
> then «אז תתקן את זה גם עכשיו»). The file to paste is
> [`migration-timing.yml`](./migration-timing.yml), byte for byte, as
> `.github/workflows/migration-timing.yml` (the sandbox cannot write
> `.github/workflows/**`). sha256 of the prepared file:
> `2c90b8cc4e945612aa09b3d536d45e0921916a4e2041a982053b8f8df6dbab98`.

## 1 · Why

CI runs migrations only on an empty or seeded database. A revision that fails on
real rows (a `NOT NULL` over old NULLs, a `CHECK` over old values) or locks a big
table while rewriting it is found at deploy time. GitLab runs every merge
request's migrations on a copy of production and publishes the times; its
guideline is 3 minutes or less for a regular migration and 10 for post-deploy
(docs.gitlab.com/development/migration_style_guide). Step C of MEH-4443
(timestamptz, FK indexes, NOT NULL booleans) is exactly that kind of change.

## 2 · What it adds

- **When:** a PR that touches `backend/alembic/versions/**` or the script, and by
  hand. A fork PR is skipped (no secrets).
- **Where:** the same runner choice as every other job (self-hosted in private
  mode), a `postgres:18` service.
- **What:**
  1. The three staging-drill steps copied unchanged from
     `backup-restore-verify.yml`: secret present and it is the staging proxy,
     PostgreSQL 18 client, the role is read-only.
  2. `migration-timing.sh --self-test` as the control (a 2 s revision with a 1 s
     limit and a `NOT NULL` over NULLs must both go red).
  3. `pg_dump` staging piped into `pg_restore` on the empty service database (no
     dump file exists at any point, nothing is uploaded), then `vacuumdb
     --analyze-only` so row counts and the planner match real tables.
     First, a step silences the database container's own log: GitHub prints it when
     the job ends, and Postgres writes the failing row there. Restore errors show
     the table name only.
  4. `migration-timing.sh --target … --max-seconds 180`: `alembic upgrade +1`
     until head, timing each, and naming each existing table whose
     `relfilenode` changed (a rewrite). The table goes to the job summary. A branch
     point (two revisions before a merge) is timed as one step and labelled so.
     On a failure the log shows the error lines only: Postgres `DETAIL` lines and
     SQLAlchemy `[parameters: …]` carry row values and are removed (self-test
     case 4 shows a duplicated value would otherwise be printed).
- **Fails on:** a revision error, a revision over 180 s, a branch behind staging
  (with a message to merge staging). A rewrite is a `::warning::`, not a failure.

## 3 · What it does not do

**Since 23/12 (MEH-4467)** each revision runs alone, then back and forward again,
and the merge queue waits for the check on a PR with a revision. The rest of this
section is the state on 08/12; that the check is non-required is no longer true.

- Read production. The secret check refuses anything that is not `ci_backup_ro`
  on the staging proxy.
- Measure lock waits (there is no traffic on the copy).
- Isolate the PR's code. Migration files are Python from the PR, and they run
  next to a copy of real staging data, with network access. The secret itself is
  not in that step's environment, and checkout keeps no credentials
  (`persist-credentials: false`). Anyone who can open a PR here can already edit
  a workflow, so this adds no privilege; it is why the check stays non-required
  and same-repo only (fork PRs are skipped).
- Block a merge by itself: it is not a required check. Read its summary on every
  migration PR (the Fable reviewer of a RED PR is asked to).

## 4 · Measured before writing this

Reviewed by a fresh subagent (rule 5a); every finding fixed: row values in the
log, `reltuples` -1 before ANALYZE, branch points, runner env URLs, credentials.


- `--self-test` on local PostgreSQL 16: 5 of 5 cases behave (2 green, 3 red).
  With the old unfiltered log, case 4 fails and prints `Key (note)=(zzzzzzz) is
  duplicated`.
- On the real chain (local DB at head, `downgrade -3`, then the script): three
  rows, ~1 s each, `none` rewritten, exit 0.
