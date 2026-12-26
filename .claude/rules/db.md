---
paths:
  - "backend/**/*.py"
---

# Database rules

Schema authority and migration safety. Sourced from MEH-267 post-mortem
(PR #304 / MEH-265). Full Alembic workflow: [docs/MIGRATIONS.md](../../docs/MIGRATIONS.md).

---

## Schema changes via Alembic only

**Schema changes via Alembic only.** `_migrate_columns()` removed in
MEH-267. Guide: [docs/MIGRATIONS.md](../../docs/MIGRATIONS.md).
`scripts/checks/prose-rules-guard.sh` (R3) fails a `.create_all(` outside `backend/app/startup.py` or a
`_migrate_columns` function anywhere in `backend/`.

Two parallel schema owners (`create_all` on boot + `_migrate_columns()`) broke
production login in MEH-265; Alembic is now the sole schema authority.

---

**A new column says what it holds (MEH-3643).** Every column added to a model
gets a row in `docs/privacy/columns.tsv`: a category from the privacy page's
`DATA_ITEMS`, or `not-personal`, with a reason. A personal-data category that the
page does not yet describe means the page changes in the same PR.
`tests/test_privacy_column_ledger.py` fails on a column with no row. Every
column that existed on 21/11/2026 was classified under MEH-3644, so
`docs/privacy/column-baseline.txt` is empty and stays empty (ceiling 0).

---

## Migration safety

Before any PR that touches `backend/app/models/`, `backend/app/routers/`,
or `backend/app/auth.py`:

1. Generate Alembic revision: see [docs/MIGRATIONS.md](../../docs/MIGRATIONS.md).
2. Update [.ai/diagrams/db-schema.md](../../.ai/diagrams/db-schema.md)
   if columns/tables changed.
3. Verify locally: drop tables → `alembic upgrade head` → confirm
   `/health` returns 200 and `/producers` works.

Model↔migration drift is caught by `alembic check` (MEH-836).
A new revision is linted by squawk (`scripts/ci/squawk-new-revisions.sh`) and
waits at most 5 s for a lock; the CREATE INDEX CONCURRENTLY recipe and the
`# squawk-ok:` waiver are in docs/MIGRATIONS.md «נעילות» (MEH-4275).
It also runs forward, back and forward again on a copy of staging
(`scripts/ci/migration-timing.sh`); the merge queue waits for both (MEH-4467).
A new or dropped table needs no workflow edit: the CI step compares the
migrated table set with `Base.metadata` (`scripts/ci/schema_tables.py`,
MEH-4428; `EXPECTED_TABLES` is retired). CC may write
revision files under `backend/alembic/versions/**`; apply is automatic on boot.

**What waits for Sapir (24/12/2026, on a card: «רק מחיקה או שינוי של מידע»):**

- **An addition does not wait for her:** a new table, a nullable column or one
  with a default, an index, a constraint on new rows. It merges when both checks
  above are green and the rule-5a reviewer has read it.
- **What deletes or changes existing data waits for her**, with a short plain
  explanation: dropping a table or column, a `DELETE` or `UPDATE` of rows (a
  backfill too), a type change, `NOT NULL` on an existing column, or SQL the
  check cannot read. After her yes the revision file carries
  `# sapir-ok: <link to her message>`; without it squawk's job fails
  (`SAPIR_RULES`). The script reads that a link is there; the reviewer opens it
  and checks that she said yes to this change.

חריג merge-revision ריק — ראו ADR-025 Amendment 18/07/2026.

---

## Architectural smell — two parallel mechanisms

See [workflow.md](./workflow.md) → «Architectural smell detection» Smell #1.
