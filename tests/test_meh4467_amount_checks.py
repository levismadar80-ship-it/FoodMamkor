"""
Module:   test_meh4467_amount_checks
Purpose:  The database refuses a negative price or amount, a quantity below one
          and a star rating outside 1 to 5; and a new column of that kind
          cannot arrive without a CHECK.
Touches:  the test database only (rows, and one rolled-back DDL transaction).
Related:  backend/alembic/versions/20261223_2200_f4d8b1e6a3c9_meh4467_amount_checks.py
History:  MEH-4467 (creation)
"""

import contextlib
import importlib.util
import re
from datetime import timedelta
from pathlib import Path

import pytest
from conftest import auth_header, make_producer, make_user
from pydantic import ValidationError
from sqlalchemy import CheckConstraint, Integer, Numeric, SmallInteger, text
from sqlalchemy.exc import IntegrityError

from app.database import Base, engine
from app.models.catalog import Product
from app.models.engagement import ProducerReview
from app.schemas.admin_on_behalf import AdminEventCreate, AdminEventUpdate
from app.schemas.events import EventCreate, EventUpdate
from app.utils.clock import israel_today

_REVISION = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions/20261223_2200_f4d8b1e6a3c9_meh4467_amount_checks.py"
)
_spec = importlib.util.spec_from_file_location("rev_f4d8b1e6a3c9", _REVISION)
assert _spec and _spec.loader
revision = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(revision)
RULES = revision.AMOUNT_RULES
OURS = {f"ck_{table}_amounts" for table in RULES}

# A number column whose name says it holds money, a quantity, a limit or stars.
_AMOUNT_NAME = re.compile(
    r"price(?!_list_version)|(^|_)fee|agorot|quantity|(^|_)qty|min_order|free_.*above|"
    r"delivery_days_m|participants|max_units|duration_minutes|^stars$"
)


def _squash(sql: str) -> str:
    return " ".join(sql.split())


def _checks(table) -> list[CheckConstraint]:
    return [c for c in table.constraints if isinstance(c, CheckConstraint)]


def test_models_carry_the_revisions_checks():
    found = {
        str(c.name): (table.name, _squash(str(c.sqltext)))
        for table in Base.metadata.sorted_tables
        for c in _checks(table)
        if str(c.name) in OURS
    }
    assert found == {
        f"ck_{table}_amounts": (table, _squash(rule)) for table, rule in RULES.items()
    }


def test_every_amount_column_has_a_check():
    """The next price or quantity column fails here until the database holds it."""
    missing = []
    for table in Base.metadata.sorted_tables:
        held = " ".join(str(c.sqltext) for c in _checks(table))
        for column in table.columns:
            if not isinstance(column.type, Integer | SmallInteger | Numeric):
                continue
            if column.primary_key or not _AMOUNT_NAME.search(column.name):
                continue
            if not re.search(rf"\b{column.name}\b", held):
                missing.append(f"{table.name}.{column.name}")
    assert missing == []


@pytest.mark.parametrize(
    "schema", [EventCreate, EventUpdate, AdminEventCreate, AdminEventUpdate]
)
def test_event_schemas_refuse_a_negative_places_limit(schema):
    with pytest.raises(ValidationError) as caught:
        schema.model_validate({"max_participants": -5})
    assert ("max_participants",) in {e["loc"] for e in caught.value.errors()}


def test_a_negative_places_limit_is_a_422_not_a_500(client, db):
    owner = make_user(db, role="producer")
    owner.producer_id = make_producer(db).id
    db.commit()
    payload = {
        "title": "סדנת לחם",
        "event_date": (israel_today() + timedelta(days=7)).isoformat(),
        "city": "חיפה",
        "category": "workshop",
        "max_participants": -5,
    }
    r = client.post("/events", json=payload, headers=auth_header(owner))
    assert r.status_code == 422, r.text
    assert [e["loc"][-1] for e in r.json()["detail"]] == ["max_participants"]


def test_a_negative_price_is_refused_and_zero_and_empty_are_stored(db):
    producer = make_producer(db)
    db.add(Product(producer_id=producer.id, name="לחם", price_min=0, price_max=None))
    db.commit()
    db.add(Product(producer_id=producer.id, name="לחם", price_min=-1))
    with pytest.raises(IntegrityError, match="ck_products_amounts"):
        db.commit()
    db.rollback()


def test_six_stars_are_refused(db):
    producer = make_producer(db)
    customer = make_user(db)
    db.add(ProducerReview(producer_id=producer.id, user_id=customer.id, stars=6))
    with pytest.raises(IntegrityError, match="ck_producer_reviews_amounts"):
        db.commit()
    db.rollback()


class _Context:
    as_sql = False

    def autocommit_block(self):
        # The test keeps its one transaction, to roll it all back.
        return contextlib.nullcontext()


class _Op:
    """The alembic calls the revision makes, on one connection."""

    def __init__(self, conn):
        self.conn = conn

    def get_context(self):
        return _Context()

    def execute(self, sql):
        self.conn.execute(text(sql))

    def get_bind(self):
        return self.conn


def _validated(conn) -> dict[str, bool]:
    rows = conn.execute(
        text(
            "SELECT conname, convalidated FROM pg_constraint "
            "WHERE conname LIKE 'ck_%_amounts'"
        )
    )
    return {str(n): bool(v) for n, v in rows if str(n) in OURS}


def test_upgrade_leaves_a_check_unvalidated_when_an_old_row_breaks_it(db, monkeypatch):
    """An old negative price must not fail the deploy: its CHECK is added NOT
    VALID and stays so; every other CHECK is validated."""
    product = Product(
        producer_id=make_producer(db).id, name="לחם", price_min=1, price_max=2
    )
    db.add(product)
    db.flush()
    row = {"id": product.id}
    db.commit()  # ends the session's transaction, so it holds no lock below
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            monkeypatch.setattr(revision, "op", _Op(conn))
            revision.downgrade()
            assert _validated(conn) == {}
            negative = text("UPDATE products SET price_min = -3 WHERE id = :id")
            conn.execute(negative, row)
            revision.upgrade()
            # A run cut short runs again: nothing is added twice.
            revision.upgrade()
            state = _validated(conn)
            assert state == {name: name != "ck_products_amounts" for name in OURS}
            # NOT VALID still checks a new write.
            conn.execute(text("SAVEPOINT s"))
            with pytest.raises(IntegrityError):
                conn.execute(negative, row)
            conn.execute(text("ROLLBACK TO SAVEPOINT s"))
        finally:
            trans.rollback()
