"""boolean flags: NOT NULL, the Contract half of 9494f32ec563 (MEH-4443 C2)

Revision ID: 344c57283756
Revises: 3e34086fbb85
Create Date: 2026-12-22 22:00:00.000000+00:00

MEH-4443 step C, part 2b. Sapir chose all of step C on 8/12/2026 and, on
8/12 16:48, "backfill default + NOT NULL (Expand-Contract)" for the 26
nullable booleans. 9494f32ec563 (the Expand half, #6563) gave each column a
server default and set its NULLs. It has been on production since the
release that carried it, and the code that answers a null flag with 422
(`_reject_null_flag` in the producer, events and experiences schemas)
shipped with it. This is the Contract half (ADR-007).

1. The same UPDATEs run again first. An older app version could still write
   NULL between that deploy and the new code going live, so the same NULL ->
   meaning mapping is applied once more. It touches only NULL rows and is
   idempotent. The mapping is imported from 9494f32ec563, so the two
   revisions cannot drift apart.
2. SET NOT NULL on each column. Postgres scans the table to check it, under
   ACCESS EXCLUSIVE. These tables hold hundreds to a few thousand rows, so
   the scan takes milliseconds; env.py's lock_timeout (5 s) stops the
   revision instead of queueing traffic behind it if a lock is held. For a
   large table the CHECK NOT VALID + VALIDATE route would avoid the long
   lock. Here it would add four statements per column for no gain.

Downgrade drops NOT NULL. The values stay.
"""

import importlib.util
from pathlib import Path
from typing import Sequence, Union

from alembic import op

# squawk-ok: adding-not-nullable-field — these tables hold hundreds to a few thousand rows, so the scan is milliseconds; lock_timeout is 5 s
# squawk-ok: updates-rows — only rows where the flag is NULL, set to what NULL already meant (9494f32ec563 did the same); way back: the daily backup, no code reads a NULL flag
# sapir-ok: https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaU5eDuffdyMpkZtvrksqgn3#cmsg_012An1cYf6zVpChkmTfa5HWa71dq8oJc1i5254cpL1uykL

revision: str = "344c57283756"
down_revision: Union[str, None] = "3e34086fbb85"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _expand_flags():
    """The (table, column, default, null_means) list of the Expand revision."""
    path = Path(__file__).with_name("9494f32ec563_meh4443_bool_defaults_backfill.py")
    spec = importlib.util.spec_from_file_location("_meh4443_bool_expand", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.FLAGS


def upgrade() -> None:
    flags = _expand_flags()
    for table, column, _default, null_means in flags:
        op.execute(f"UPDATE {table} SET {column} = {null_means} WHERE {column} IS NULL")
    for table, column, _default, _null_means in flags:
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET NOT NULL")


def downgrade() -> None:
    for table, column, _default, _null_means in _expand_flags():
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} DROP NOT NULL")
