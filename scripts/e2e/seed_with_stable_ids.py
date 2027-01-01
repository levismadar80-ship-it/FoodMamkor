"""
Module:   seed_with_stable_ids
Purpose:  Run one seed script so that its rows get the same ids in every fresh
          E2E database. The site shuffles businesses by md5(id + day)
          (producer_queries._daily_key). With ids drawn at random, each CI run
          had an order of its own: a test that leaned on «the first business»
          failed once and passed on the retry, and nobody could see it again.
          Now the order depends on the date alone. It still changes every day,
          so a test that leans on it still fails, and the failure can be
          repeated.
Usage:    python seed_with_stable_ids.py <script.py> [args]   (cwd: backend/)
Related:  start-local-backend.sh (its only caller; staging is not seeded with it)
Does NOT: touch a row that comes with an id, or a row written past the ORM.
History:  MEH-4467 (31/12/2026).
"""

from __future__ import annotations

import runpy
import sys
import uuid
from collections import Counter
from pathlib import Path

NAMESPACE = uuid.uuid5(uuid.NAMESPACE_DNS, "e2e.mehamakor.co.il")


def give_stable_ids(run: str) -> None:
    """The nth new row of a table, in this run of this script, always gets one id."""
    from sqlalchemy import UUID, event

    from app.database import Base

    made: Counter[str] = Counter()

    @event.listens_for(Base, "before_insert", propagate=True)
    def _id(mapper, _connection, row) -> None:
        key = mapper.primary_key
        if len(key) != 1 or not isinstance(key[0].type, UUID):
            return
        attr = mapper.get_property_by_column(key[0]).key
        if getattr(row, attr) is not None:
            return
        table = mapper.local_table.name
        made[table] += 1
        setattr(row, attr, uuid.uuid5(NAMESPACE, f"{run}|{table}|{made[table]}"))


if __name__ == "__main__":
    script, sys.argv = sys.argv[1], sys.argv[1:]
    sys.path[0] = str(Path(script).resolve().parent)
    sys.path.insert(1, str(Path.cwd()))
    give_stable_ids(" ".join(sys.argv))
    runpy.run_path(script, run_name="__main__")
