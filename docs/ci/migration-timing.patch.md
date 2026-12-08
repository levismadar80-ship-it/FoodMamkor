# Patch — new workflow `migration-timing.yml`: a PR's migrations run on a copy of staging (MEH-4458)

> **Status: pending.** Prepared 08/12/2026. Sapir asked for it on 08/12 in the thread
> «Prepare the site to run in another country» («ואת הדבר ששווה להעתיק בהמשך תוסיף»,
> then «אז תתקן את זה גם עכשיו»). The file to paste is
> [`migration-timing.yml`](./migration-timing.yml), byte for byte, as
> `.github/workflows/migration-timing.yml` (the sandbox cannot write
> `.github/workflows/**`). sha256 of the prepared file:
> `ef5c3c1aacc07eb4b4e30996136646182c2166853fb301080c5e943711c3ee8e`.
> The register row moves to `applied` in the PR that carries the workflow.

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
  3. `pg_dump` staging → `pg_restore` into the empty service database. The dump
     sits under `RUNNER_TEMP`, is deleted right after the restore and again by an
     `always()` step, and is never uploaded.
  4. `migration-timing.sh --target … --max-seconds 180`: `alembic upgrade +1`
     until head, timing each, and naming each existing table whose
     `relfilenode` changed (a rewrite). The table goes to the job summary.
- **Fails on:** a revision error, a revision over 180 s, a branch behind staging
  (with a message to merge staging). A rewrite is a `::warning::`, not a failure.

## 3 · What it does not do

- Read production. The secret check refuses anything that is not `ci_backup_ro`
  on the staging proxy.
- Measure lock waits (there is no traffic on the copy).
- Block a merge by itself: it is not a required check. Read its summary on every
  migration PR (the Fable reviewer of a RED PR is asked to).

## 4 · Measured before writing this

- `--self-test` on local PostgreSQL 16: 3 of 3 cases behave (1 green, 2 red).
- On the real chain (local DB at head, `downgrade -3`, then the script): three
  rows, ~1 s each, `none` rewritten, exit 0.
