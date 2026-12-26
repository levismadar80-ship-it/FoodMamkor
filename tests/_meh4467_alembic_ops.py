"""
Module:   _meh4467_alembic_ops
Purpose:  Load one Alembic revision and run it on an open connection, inside
          the test's own transaction, so that the test can roll it all back.
Does NOT: run the chain from the first revision to head; CI's migration job
          does that, CONCURRENTLY included.
History:  MEH-4467 (creation)
"""

import contextlib
import importlib.util
from pathlib import Path

from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext

_VERSIONS = Path(__file__).resolve().parents[1] / "backend/alembic/versions"


def load_revision(filename: str):
    spec = importlib.util.spec_from_file_location(
        filename.removesuffix(".py"), _VERSIONS / filename
    )
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class _OneTransaction:
    as_sql = False

    def autocommit_block(self):
        return contextlib.nullcontext()


class TestOps(Operations):
    """Alembic's own operations, minus the two things a transaction forbids."""

    __test__ = False

    def __init__(self, conn):
        super().__init__(MigrationContext.configure(conn))

    def get_context(self):
        return _OneTransaction()

    def create_index(self, *args, **kw):
        kw.pop("postgresql_concurrently", None)
        return super().create_index(*args, **kw)

    def drop_index(self, *args, **kw):
        kw.pop("postgresql_concurrently", None)
        return super().drop_index(*args, **kw)
