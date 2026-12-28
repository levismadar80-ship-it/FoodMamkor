"""
Module:   test_meh4443_text_length_checks
Purpose:  The database refuses an over-long text where a customer or an owner
          writes free text, at exactly the largest length the API accepts.
Touches:  the test database only (rows, and one rolled-back DDL transaction).
Related:  backend/alembic/versions/87f92b7a76b5_meh4443_text_length_checks.py
History:  MEH-4443 (creation; Sapir 21/12/2026 «מאשרת»)
"""

import contextlib
import importlib.util
from pathlib import Path

import pytest
from conftest import make_producer, make_user
from sqlalchemy import CheckConstraint, text
from sqlalchemy.exc import IntegrityError

from app.database import Base, engine
from app.models.engagement import ContactMessage, ProducerReview, Report
from app.schemas.community import ReportCreate
from app.schemas.product_order_buy import NoteIn, OrderCreateIn, ProposeChangeIn
from app.schemas.product_order_custom import CustomRequestIn
from app.schemas.rescue import RescueReviewCreate
from app.schemas.reviews import ReviewCreateNested, ReviewReplyUpdate
from app.schemas.site import ContactIn

_REVISION = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions/87f92b7a76b5_meh4443_text_length_checks.py"
)
_spec = importlib.util.spec_from_file_location("rev_87f92b7a76b5", _REVISION)
assert _spec and _spec.loader
revision = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(revision)
LIMITS = revision.TEXT_LIMITS

# The API field each column's text comes from. A column whose writers have
# different caps lists all of them; the DB limit must be the largest.
_API_FIELDS = {
    ("producer_reviews", "body"): [(ReviewCreateNested, "body")],
    ("producer_reviews", "reply"): [(ReviewReplyUpdate, "reply")],
    ("rescue_reviews", "comment"): [(RescueReviewCreate, "comment")],
    ("product_orders", "note"): [(OrderCreateIn, "note"), (CustomRequestIn, "text")],
    ("product_orders", "proposal_note"): [(ProposeChangeIn, "note")],
    ("product_order_events", "note"): [(NoteIn, "note"), (ProposeChangeIn, "note")],
    ("reports", "reason"): [(ReportCreate, "reason")],
}
# ContactIn's 5000 plus the «נושא: <label>\n\n» the router stores in front.
_CONTACT_PREFIX_ROOM = 100


def _max_length(model, field: str) -> int:
    for meta in model.model_fields[field].metadata:
        if getattr(meta, "max_length", None) is not None:
            return int(meta.max_length)
    raise AssertionError(f"{model.__name__}.{field} has no max_length")


def _model_checks() -> dict[str, tuple[str, str]]:
    found = {}
    for table in Base.metadata.sorted_tables:
        for c in table.constraints:
            if isinstance(c, CheckConstraint) and str(c.name).endswith("_len"):
                found[str(c.name)] = (table.name, str(c.sqltext))
    return found


def test_models_carry_the_revisions_checks():
    checks = _model_checks()
    for name, table, column, most in LIMITS:
        assert checks.get(name) == (table, f"char_length({column}) <= {most}"), name
    # No model check without a revision behind it.
    assert set(checks) == {name for name, *_ in LIMITS}


@pytest.mark.parametrize(("name", "table", "column", "most"), LIMITS)
def test_each_limit_is_the_largest_the_api_accepts(name, table, column, most):
    if table == "contact_messages":
        typed = _max_length(ContactIn, "message")
        assert typed < most <= typed + _CONTACT_PREFIX_ROOM
        return
    caps = [_max_length(model, field) for model, field in _API_FIELDS[(table, column)]]
    assert most == max(caps), (name, caps)


def test_contact_message_at_the_limit_is_stored_and_one_more_is_refused(db):
    db.add(ContactMessage(name="ספיר", email="a@example.com", message="ש" * 5100))
    db.commit()
    db.add(ContactMessage(name="ספיר", email="b@example.com", message="ש" * 5101))
    with pytest.raises(IntegrityError, match="ck_contact_messages_message_len"):
        db.commit()
    db.rollback()


def test_review_body_and_reply_are_checked_in_characters_not_bytes(db):
    producer = make_producer(db)
    customer = make_user(db)
    # 500 Hebrew letters are 1000 bytes: a byte count would refuse this row.
    review = ProducerReview(
        producer_id=producer.id, user_id=customer.id, stars=5, body="ט" * 500
    )
    db.add(review)
    db.commit()
    review.reply = "ת" * 1001
    with pytest.raises(IntegrityError, match="ck_producer_reviews_reply_len"):
        db.commit()
    db.rollback()


def test_report_reason_over_the_limit_is_refused(db):
    reporter = make_user(db)
    producer = make_producer(db)
    db.add(Report(reporter_id=reporter.id, producer_id=producer.id, reason="x" * 501))
    with pytest.raises(IntegrityError, match="ck_reports_reason_len"):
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
            "SELECT conname, convalidated FROM pg_constraint WHERE conname LIKE 'ck_%_len'"
        )
    )
    return {str(n): bool(v) for n, v in rows}


def test_upgrade_leaves_a_check_unvalidated_when_an_old_row_is_over(monkeypatch):
    """An old over-long row must not fail the deploy: its CHECK is added
    NOT VALID and stays so; every other CHECK is validated."""
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            for name, table, *_ in LIMITS:
                conn.execute(text(f"ALTER TABLE {table} DROP CONSTRAINT {name}"))
            conn.execute(
                text(
                    "INSERT INTO contact_messages (id, name, email, message) "
                    "VALUES (gen_random_uuid(), 'x', 'x@example.com', repeat('a', 6000))"
                )
            )
            monkeypatch.setattr(revision, "op", _Op(conn))
            revision.upgrade()
            # A run cut short runs again: nothing is added twice.
            revision.upgrade()
            state = _validated(conn)
            assert state.pop("ck_contact_messages_message_len") is False
            assert state == {
                name: True
                for name, *_ in LIMITS
                if name != "ck_contact_messages_message_len"
            }
            # NOT VALID still checks new rows.
            conn.execute(text("SAVEPOINT s"))
            with pytest.raises(IntegrityError):
                conn.execute(
                    text(
                        "INSERT INTO contact_messages (id, name, email, message) "
                        "VALUES (gen_random_uuid(), 'y', 'y@example.com', repeat('a', 5101))"
                    )
                )
            conn.execute(text("ROLLBACK TO SAVEPOINT s"))
            revision.downgrade()
            assert _validated(conn) == {}
        finally:
            trans.rollback()
