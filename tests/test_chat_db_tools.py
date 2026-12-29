"""MEH-586: the chat's own read-only query (get_site_stats) + the mcp_reader role.

The counts, role tests proving writes,
`users` and the PII columns of `producers` are denied, and a drift test
pinning the grant mirror to the union of the two migrations. The test schema comes from
create_all (no migration run), so the fixture applies the DDL mirror
`chat_db_tools.READER_ROLE_SQL` — the same grants as revisions a29c7a4a41e7 +
c05dbc247ca1 (MEH-2952: producers.is_test).
"""

import ast
import re
import time
from datetime import timedelta
from pathlib import Path

import pytest
from app.models.models import Category, Event, ProducerCategory
from app.services import chat_db_tools
from app.utils.clock import israel_today
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.conftest import make_producer

MIGRATION = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions/20261028_1200_a29c7a4a41e7_meh586_mcp_reader_role.py"
)


@pytest.fixture(autouse=True)
def _reader_role():
    # Function-scoped on purpose: test_lifespan_init's `empty_database` runs
    # drop_all, and a DROP TABLE takes its grants with it, so a module-scoped
    # grant could be gone by the next test on the same xdist worker.
    # Retried defensively on "tuple concurrently updated". Round-2 review
    # (28/10) saw it only when sessions share ONE database, which CI's
    # per-worker databases avoid; the cluster-wide role race is handled in
    # READER_ROLE_SQL itself. The match is narrow, so no other error is
    # swallowed.
    for attempt in range(5):
        try:
            with chat_db_tools.engine.connect() as conn, conn.begin():
                for stmt in chat_db_tools.READER_ROLE_SQL:
                    conn.execute(text(stmt))
            break
        except DBAPIError as exc:
            if "concurrently" not in str(exc) or attempt == 4:
                raise
            time.sleep(0.05 * (attempt + 1))
    yield


def _category(db, name: str, slug: str) -> Category:
    cat = Category(name=name, emoji="🥬", slug=slug)
    db.add(cat)
    db.flush()
    return cat


def _attach(db, producer, category) -> None:
    db.add(ProducerCategory(producer_id=producer.id, category_id=category.id))
    db.commit()


# ---------- happy paths ----------


def test_get_site_stats_counts_only_approved(db):
    cheese = _category(db, "גבינות", "cheese")
    a = make_producer(db, name="א", city="חיפה")
    _attach(db, a, cheese)
    make_producer(db, name="ב", city="חיפה")
    make_producer(db, name="טיוטה", city="אילת", status="draft")
    db.add(
        Event(
            producer_id=a.id,
            title="שוק",
            event_date=israel_today() + timedelta(days=1),
            category="שוק",
            is_active=True,
        )
    )
    db.commit()

    stats = chat_db_tools.get_site_stats()
    assert stats == {
        "approved_producers": 2,
        "cities": 1,
        "categories_in_use": 1,
        "upcoming_events": 1,
    }


def test_organizer_is_not_a_business_but_its_events_are_counted(db):
    # ADR-036 (MEH-2459): kind='organizer' rows exist only to own events. The
    # business numbers must not count them; the events number must. Shown red
    # against the pre-ADR filter (status='approved' alone).
    bread = _category(db, "לחם", "bread")
    business = make_producer(db, name="לחם לוטם", city="תל אביב")
    _attach(db, business, bread)
    organizer = make_producer(db, name="שוק גלם", city="תל אביב")
    organizer.kind = "organizer"
    db.add(ProducerCategory(producer_id=organizer.id, category_id=bread.id))
    db.add(
        Event(
            producer_id=organizer.id,
            title="שוק גלם בנמל",
            event_date=israel_today() + timedelta(days=3),
            city="תל אביב",
            category="שוק",
            is_active=True,
        )
    )
    db.commit()

    stats = chat_db_tools.get_site_stats()
    assert (
        stats["approved_producers"],
        stats["cities"],
        stats["categories_in_use"],
    ) == (1, 1, 1)
    # ...and the organizer's market is counted.
    assert stats["upcoming_events"] == 1


# ---------- the role itself ----------


def test_mcp_reader_cannot_write(db):
    # Through the real tool path: READ ONLY rejects the write first.
    with (
        pytest.raises(
            chat_db_tools.ChatDbToolError, match="read-only|permission denied"
        ),
        chat_db_tools.reader_transaction() as conn,
    ):
        conn.execute(
            text("INSERT INTO categories (name, emoji, slug) VALUES ('x', 'y', 'z')")
        )
    with chat_db_tools.engine.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM categories")).scalar_one() == 0


def test_mcp_reader_cannot_read_users(db):
    with (
        pytest.raises(chat_db_tools.ChatDbToolError, match="permission denied"),
        chat_db_tools.reader_transaction() as conn,
    ):
        conn.execute(text("SELECT COUNT(*) FROM users"))


def test_mcp_reader_grants_alone_deny_writes(db):
    # Second layer, without READ ONLY: the role's grants by themselves refuse
    # the INSERT, so dropping READ ONLY by mistake would not open writes.
    with (
        pytest.raises(DBAPIError, match="permission denied"),
        chat_db_tools.engine.connect() as conn,
        conn.begin(),
    ):
        conn.execute(text(f"SET LOCAL ROLE {chat_db_tools.READER_ROLE}"))
        conn.execute(
            text("INSERT INTO categories (name, emoji, slug) VALUES ('x', 'y', 'z')")
        )


@pytest.mark.parametrize(
    "column", ["phone", "contact_email", "contact_name", "address", "whatsapp_group"]
)
def test_mcp_reader_cannot_read_producer_pii(db, column):
    make_producer(db, name="חווה", city="חיפה")
    # Positive control: the role CAN read a granted column of the same table,
    # so the denial below is the column boundary, not a role with no grants.
    with chat_db_tools.reader_transaction() as conn:
        assert conn.execute(text("SELECT name FROM producers")).scalar_one() == "חווה"
        assert (
            conn.execute(text("SELECT kind FROM producers")).scalar_one() == "producer"
        )
    with (
        pytest.raises(chat_db_tools.ChatDbToolError, match="permission denied"),
        chat_db_tools.reader_transaction() as conn,
    ):
        conn.execute(text(f"SELECT {column} FROM producers"))


GRANT_MIGRATION = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions/20261111_1800_c05dbc247ca1_meh2952_mcp_reader_is_test.py"
)
_GRANT_RE = re.compile(r"GRANT SELECT \(([^)]*)\) ON (\w+) TO mcp_reader")


def _module_constant(src: str, name: str):
    """The literal value of a module-level `NAME = ...` in a revision file."""
    for node in ast.parse(src).body:
        if isinstance(node, ast.Assign) and any(
            isinstance(t, ast.Name) and t.id == name for t in node.targets
        ):
            return ast.literal_eval(node.value)
    raise AssertionError(f"{name} not found")


def _function_calls(src: str, name: str) -> list[str]:
    """The SQL each statement of a revision's `name()` executes, resolved.

    Every statement must be `op.execute(<str>)`; the argument may be a module
    constant, a literal, or an f-string over module constants. Anything else
    (a second kind of statement, a body that is only `pass`) comes back as a
    marker, so the comparison fails.
    """
    fn = next(
        n
        for n in ast.parse(src).body
        if isinstance(n, ast.FunctionDef) and n.name == name
    )
    out: list[str] = []
    for stmt in fn.body:
        call = getattr(stmt, "value", None)
        if not (
            isinstance(stmt, ast.Expr)
            and isinstance(call, ast.Call)
            and ast.unparse(call.func) == "op.execute"
            and len(call.args) == 1
        ):
            out.append(f"<not op.execute: {ast.unparse(stmt)}>")
            continue
        arg = call.args[0]
        if isinstance(arg, ast.Name):
            out.append(_module_constant(src, arg.id))
        elif isinstance(arg, ast.Constant):
            out.append(arg.value)
        elif isinstance(arg, ast.JoinedStr):
            out.append(
                "".join(
                    v.value
                    if isinstance(v, ast.Constant)
                    else _module_constant(src, v.value.id)
                    for v in arg.values
                )
            )
        else:
            out.append(f"<unresolved: {ast.unparse(arg)}>")
    return out


def _columns_by_table(grants) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    for grant in grants:
        m = _GRANT_RE.fullmatch(grant)
        assert m, f"not a column-level SELECT grant: {grant!r}"
        out.setdefault(m.group(2), set()).update(
            c.strip() for c in m.group(1).split(",")
        )
    return out


def test_grant_mirror_matches_migration():
    # READER_ROLE_SQL is what the tests run; the migrations are what
    # production runs. MEH-2952: production's grants are the UNION of
    # a29c7a4a41e7 (the role, six tables) and c05dbc247ca1 (producers.is_test),
    # and that union must equal READER_COLUMNS column for column.
    src = MIGRATION.read_text(encoding="utf-8")
    grant_src = GRANT_MIGRATION.read_text(encoding="utf-8")
    union = _columns_by_table(_module_constant(src, "GRANTS"))
    for table, cols in _columns_by_table(
        [_module_constant(grant_src, "GRANT")]
    ).items():
        union.setdefault(table, set()).update(cols)
    expected = {t: set(c) for t, c in chat_db_tools.READER_COLUMNS.items()}
    assert union == expected
    # ...and each upgrade() executes its grants, never a table-level GRANT
    # that would bypass the column list.
    upgrade_body = src.split("def upgrade()", 1)[1].split("def downgrade()", 1)[0]
    assert "for grant in GRANTS" in upgrade_body
    assert "GRANT SELECT ON" not in upgrade_body
    # c05dbc247ca1: upgrade() is exactly `op.execute(GRANT)` and downgrade() is
    # exactly the column-level REVOKE. A table-level REVOKE would also clear
    # a29c7a4a41e7's six column grants on producers.
    assert _function_calls(grant_src, "upgrade") == [
        "GRANT SELECT (is_test) ON producers TO mcp_reader"
    ]
    assert _function_calls(grant_src, "downgrade") == [
        "REVOKE SELECT (is_test) ON producers FROM mcp_reader"
    ]
    # the revision grants is_test and nothing else
    assert _columns_by_table([_module_constant(grant_src, "GRANT")]) == {
        "producers": {"is_test"}
    }


def test_test_business_absent_from_the_site_numbers(db):
    """MEH-2952: a seeded test business (is_test) is not in the
    site's numbers, with an ordinary business as the control on the same path."""
    # The test row gets its own city and its own extra category, so the
    # site-stats city and category counts discriminate too (reviewer, round 1).
    cat = _category(db, "דבש", "honey")
    test_cat = _category(db, "שמן זית", "olive-oil")
    control = make_producer(db, name="דבש הבקרה", city="חיפה")
    hidden = make_producer(db, name="דבש הניסוי", city="אילת")
    hidden.is_test = True
    db.commit()
    _attach(db, hidden, test_cat)
    for p in (control, hidden):
        _attach(db, p, cat)
        db.add(
            Event(
                producer_id=p.id,
                title=f"שוק של {p.name}",
                event_date=israel_today() + timedelta(days=1),
                category="שוק",
                city="חיפה",
                is_active=True,
            )
        )
    db.commit()

    assert chat_db_tools.get_site_stats() == {
        "approved_producers": 1,
        "cities": 1,
        "categories_in_use": 1,
        "upcoming_events": 1,
    }
