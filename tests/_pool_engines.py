"""
Module:   _pool_engines
Purpose:  A pool-behaviour test builds its engine on SQLite and on the test
          Postgres, so a lane or checkout rule that holds only on SQLite's
          single-file driver is caught (MEH-4443 text limits, «SQLite-only
          tests on Postgres»).
Touches:  the worker's test database (DATABASE_URL set by tests/conftest.py);
          opens only `SELECT` connections, writes nothing.
Does NOT: provision a database; conftest does.
History:  MEH-4443 (creation).
"""

from __future__ import annotations

import os
from typing import Any

import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

ENGINE_KINDS = ("sqlite", "postgres")

# A parametrize mark for a test that takes `engine_kind`.
engine_kinds = pytest.mark.parametrize("engine_kind", ENGINE_KINDS)


def pool_engine(engine_kind: str, **pool: Any) -> Engine:
    """An engine of `engine_kind` with the given pool arguments."""
    if engine_kind == "sqlite":
        return create_engine(
            "sqlite+pysqlite://", connect_args={"check_same_thread": False}, **pool
        )
    return create_engine(os.environ["DATABASE_URL"], **pool)
