"""
Module:   test_meh4467_null_timestamps
Purpose:  Two places read a nullable timestamp as if it were always set. A
          report row with no created_at took the admin reports list down, and a
          locked order with no expires_at raised in the sweeper. Each test fails
          without its fix.
Does NOT: touch the database: the rows are built in memory and the sweeper's
          query is a stand-in, so the check runs with or without Postgres.
Related:  backend/app/routers/reports.py (_admin_row),
          backend/app/services/product_order_sweeper.py (_expire_one)
History:  MEH-4467 (found when the model columns were typed: mypy had read the
          code after these tests as unreachable)
"""

import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock

from app.models.engagement import Report
from app.routers.reports import _admin_row
from app.services import product_order_sweeper


def test_a_report_without_created_at_is_listed_with_null() -> None:
    report = Report(
        id=uuid.uuid4(),
        reporter_id=None,
        reason="spam",
        category="other",
        status="open",
        created_at=None,
    )
    row = _admin_row(report, None)
    assert row["created_at"] is None
    assert row["guest"] is True


def test_a_report_with_created_at_keeps_its_time() -> None:
    when = datetime(2026, 12, 31, 12, 0, tzinfo=timezone.utc)
    report = Report(id=uuid.uuid4(), reason="spam", status="open", created_at=when)
    assert _admin_row(report, None)["created_at"] == when.isoformat()


def _db_holding(order: object) -> MagicMock:
    """A session whose locking query, however it is chained, finds `order`."""
    db = MagicMock()
    query = db.query.return_value
    for step in ("filter", "populate_existing", "with_for_update"):
        getattr(query, step).return_value = query
    query.first.return_value = order
    return db


def test_a_locked_order_without_expires_at_is_left_alone() -> None:
    order = MagicMock(status="pending", expires_at=None)
    db = _db_holding(order)
    now = datetime(2026, 12, 31, 12, 0, tzinfo=timezone.utc)
    assert product_order_sweeper._expire_one(db, uuid.uuid4(), now) is False
    assert db.query.return_value.first.called  # control: the row was read
    db.rollback.assert_called_once()
    db.commit.assert_not_called()
