"""The `ended_sessions` revision, run down and up again on a real database.

What GitLab asks of every migration (docs.gitlab.com, «Database Review
Guidelines»): the result of migrating and of rolling back is checked. CI runs
the chain up only, so the way back is held here. All of it happens in one
transaction of the test database that is rolled back.
"""

import importlib.util
import uuid
from pathlib import Path

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import inspect

from app.database import Base, engine
from app.models.oauth import EndedSession
from app.utils.clock import utc_now

TABLE = EndedSession.__tablename__
VERSIONS = Path(__file__).resolve().parents[1] / "backend" / "alembic" / "versions"


def _revision():
    (path,) = VERSIONS.glob("*_d4a7e1c9b6f3_*.py")
    spec = importlib.util.spec_from_file_location("rev_d4a7e1c9b6f3", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _table_differences(conn):
    """What the model has and the database does not, or the other way round."""

    def only_this_table(obj, name, type_, reflected, compare_to):
        table = obj if type_ == "table" else getattr(obj, "table", None)
        return table is not None and table.name == TABLE

    context = MigrationContext.configure(
        conn, opts={"include_object": only_this_table, "compare_type": True}
    )
    return compare_metadata(context, Base.metadata)


def test_the_table_goes_down_and_up_again(db):
    revision = _revision()
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            before = set(inspect(conn).get_table_names())
            now = utc_now()
            conn.execute(
                EndedSession.__table__.insert().values(
                    id=uuid.uuid4(), expires_at=now, created_at=now, updated_at=now
                )
            )
            with Operations.context(MigrationContext.configure(conn)):
                # Back: works with a row in the table, touches no other table.
                revision.downgrade()
                assert set(inspect(conn).get_table_names()) == before - {TABLE}
                assert _table_differences(conn) != []  # the check sees a gap
                # Forward: exactly what the model declares.
                revision.upgrade()
                assert _table_differences(conn) == []
                assert set(inspect(conn).get_table_names()) == before
        finally:
            trans.rollback()
