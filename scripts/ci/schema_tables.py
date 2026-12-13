"""The set of tables the schema should have, derived from the models — never typed.

Replaces the hand-kept ``EXPECTED_TABLES=<n>`` in ``.github/workflows/pr-checks.yml``.
That number had to be raised by hand (through the GitHub web editor, since
``.github/**`` is not written from a Claude session) in every PR that added a
table, and two PRs that each added tables could never both be right: the second
to land always went red on «Table count=…, expected …» (#6022 / #6026, 08/12).

The models already say which tables exist (``Base.metadata``, the same object
``alembic/env.py`` hands to autogenerate). So:

  --count            print how many tables the models define (no database).
  --names            print their names, one per line, sorted.
  --verify-db URL    compare the public base tables of a migrated database
                     (``alembic_version`` excluded) with the models' set; print
                     every table missing or extra and exit 1 if they differ.

The check is a set comparison, so it is stricter than the old count: a PR that
adds one table and loses another kept the count and passed; it fails here.

Run with the backend's interpreter, from anywhere:
    backend/.venv/bin/python scripts/ci/schema_tables.py --verify-db "$DATABASE_URL"
"""

from __future__ import annotations

import argparse
import os
import sys

BACKEND = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "backend")


def model_tables() -> set[str]:
    sys.path.insert(0, os.path.abspath(BACKEND))
    # app.config refuses to load without a secret; this process signs nothing.
    os.environ.setdefault("SECRET_KEY", "schema-tables-check-not-a-secret")
    from app.database import Base  # noqa: PLC0415
    import app.models.models  # noqa: F401, PLC0415  (registers every model module)

    return set(Base.metadata.tables)


def db_tables(url: str) -> set[str]:
    from sqlalchemy import create_engine, text  # noqa: PLC0415

    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            rows = conn.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'public' AND table_type = 'BASE TABLE' "
                    "AND table_name <> 'alembic_version'"
                )
            )
            return {r[0] for r in rows}
    finally:
        engine.dispose()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--count", action="store_true")
    g.add_argument("--names", action="store_true")
    g.add_argument("--verify-db", metavar="URL")
    a = p.parse_args(argv)

    want = model_tables()
    if a.count:
        print(len(want))
        return 0
    if a.names:
        print("\n".join(sorted(want)))
        return 0

    have = db_tables(a.verify_db)
    missing = sorted(want - have)
    extra = sorted(have - want)
    for t in missing:
        print(f"::error::table in the models but not in the migrated database: {t}")
    for t in extra:
        print(f"::error::table in the migrated database but not in the models: {t}")
    if missing or extra:
        print(f"Tables: database={len(have)} models={len(want)} (alembic_version excluded)")
        return 1
    print(f"Tables (excl. alembic_version) = {len(have)}, same set as the models ✓")
    return 0


if __name__ == "__main__":
    sys.exit(main())
