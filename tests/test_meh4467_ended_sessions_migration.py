"""New-table revisions, run down and up again on a real database.

What GitLab asks of every migration (docs.gitlab.com, «Database Review
Guidelines»): the result of migrating and of rolling back is checked. CI runs
the chain up only, so the way back is held here. All of it happens in one
transaction of the test database that is rolled back.
"""

import importlib.util
import uuid
from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import inspect

from app.database import Base, engine
from app.models import NewsletterPastConsent
from app.models.oauth import EndedSession
from app.utils.clock import utc_now

VERSIONS = Path(__file__).resolve().parents[1] / "backend" / "alembic" / "versions"


# The model, its revision, and what a row needs besides id and the two stamps.
NEW_TABLES = {
    "ended_sessions": (EndedSession, "d4a7e1c9b6f3", ["expires_at"], {}),
    "newsletter_past_consents": (
        NewsletterPastConsent,
        "e4c8a1f7b3d9",
        ["given_at", "ended_at"],
        {"email": "reader@example.com", "consent_version": "ads"},
    ),
}


def _revision(rev):
    (path,) = VERSIONS.glob(f"*_{rev}_*.py")
    spec = importlib.util.spec_from_file_location(f"rev_{rev}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _table_differences(conn, name_wanted):
    """What the model has and the database does not, or the other way round."""

    def only_this_table(obj, name, type_, reflected, compare_to):
        table = obj if type_ == "table" else getattr(obj, "table", None)
        return table is not None and table.name == name_wanted

    context = MigrationContext.configure(
        conn, opts={"include_object": only_this_table, "compare_type": True}
    )
    return compare_metadata(context, Base.metadata)


@pytest.mark.parametrize("table", NEW_TABLES)
def test_the_table_goes_down_and_up_again(db, table):
    model, rev, times, texts = NEW_TABLES[table]
    revision = _revision(rev)
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            before = set(inspect(conn).get_table_names())
            now = utc_now()
            conn.execute(
                model.__table__.insert().values(
                    id=uuid.uuid4(),
                    **texts,
                    **dict.fromkeys([*times, "created_at", "updated_at"], now),
                )
            )
            with Operations.context(MigrationContext.configure(conn)):
                # Back: works with a row in the table, touches no other table.
                revision.downgrade()
                assert set(inspect(conn).get_table_names()) == before - {table}
                assert _table_differences(conn, table) != []  # the check sees a gap
                # Forward: exactly what the model declares.
                revision.upgrade()
                assert _table_differences(conn, table) == []
                assert set(inspect(conn).get_table_names()) == before
        finally:
            trans.rollback()
