# MEH-4428: the table count is derived from the models, not typed

Status: applied 08/12/2026 — web-editor commits (Claude in Chrome) on
`feature/meh-4428-derived-table-count`: 0bc1fb985 (`pr-checks.yml`, sha256
215e1e37…6713) and f58328638 (`backup-restore-verify.yml` comment, sha256
6a58a4bb…822b), each equal byte for byte to the prepared file.

`EXPECTED_TABLES=<n>` in `.github/workflows/pr-checks.yml` was raised by hand in
every PR that added a table, through the GitHub web editor (`.github/**` is not
written from a Claude session, security.md). Two PRs that each added tables
could never both be right: #6022 and #6026 (08/12) both said 78 while staging
was already at 77. At least 15 patch docs in this folder exist only for that
number.

## The change

The step «Verify alembic schema» calls `scripts/ci/schema_tables.py
--verify-db "$DATABASE_URL"`, which compares the public base tables of the
migrated database with `Base.metadata` (the object `alembic/env.py` gives to
autogenerate), table by table, and names every missing or extra table.
`EXPECTED_TABLES=` and the `psql` count go away. The history comment block
stays: the applied rows of `patch-register.tsv` point into it.

Same precedent as MEH-836, which removed the hand-kept `EXPECTED_REV`.

It is stricter, not looser: a rename, or one table added and another dropped,
kept the count and passed the old step; the set comparison fails on both.

## How to check it

- Measured 08/12 on staging `e0921e171`: `alembic upgrade head` on an empty
  PostgreSQL 16 → `schema_tables.py --verify-db` prints 77 and exits 0;
  `--count` prints 77 (the old `EXPECTED_TABLES`).
- Red control: renaming `product_tags` and adding `zz_extra` → exit 1, three
  `::error::` lines naming `product_tags`, `product_tags_x`, `zz_extra`.
  The rename alone keeps the count at 77, which the old step passed.
- `backup-restore-verify.sh --self-test`: 20/20, anchor «derived (77) ==
  Base.metadata count (77)».
- Prepared file: `/mnt/project-files/ci-patches/meh-4428-pr-checks.yml`,
  sha256 `215e1e37f49401034fbc2db15dce3d0e9780c25539effc529b3d723877486713`
  (from `pr-checks.yml` at staging `e0921e171`). If `pr-checks.yml` moves
  first, re-make the file and the hash; don't paste this one.

## Also in the same session

- `.github/workflows/backup-restore-verify.yml:103-104`: the comment says
  `--expect-table-count auto` «reads EXPECTED_TABLES out of pr-checks.yml»;
  after this change it counts the models' tables. Comment only, one line.
- Three `applied` rows of `patch-register.tsv` used `EXPECTED_TABLES=` as their
  marker; they now point at their own history line in the comment block.
