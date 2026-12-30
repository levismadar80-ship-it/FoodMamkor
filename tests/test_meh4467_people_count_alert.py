"""
Module:   test_meh4467_people_count_alert
Purpose:  The weekly count counts one person once, finds a new contact column by
          itself, warns from 8,000 people, and never lets an address out: not in
          the alert, not in the log of a failed count.
Related:  backend/app/services/people_count_alert.py
History:  MEH-4467 (creation).
"""

import logging
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import Column, Integer, MetaData, String, Table, create_engine
from sqlalchemy.orm import Session

from app.database import Base
from app.services import people_count_alert as pca

ADMIN = "admin@example.com"


def _people(tables: dict[str, list[dict]]) -> int:
    """Count over a small database of its own."""
    metadata = MetaData()
    for name, rows in tables.items():
        columns = {key for row in rows for key in row}
        Table(
            name,
            metadata,
            Column("id", Integer, primary_key=True),
            *(Column(c, String) for c in sorted(columns)),
        )
    engine = create_engine("sqlite://")
    metadata.create_all(engine)
    with Session(engine) as db:
        for name, rows in tables.items():
            for row in rows:
                db.execute(metadata.tables[name].insert().values(**row))
        return pca.count_people(db, metadata)


def test_one_person_in_three_places_is_one():
    assert (
        _people(
            {
                "users": [{"email": "Dana@example.com", "phone": "050-1234567"}],
                "orders": [{"customer_phone": "+972501234567"}],
                "newsletter": [{"email": " dana@example.com "}],
            }
        )
        == 1
    )


def test_a_link_found_late_still_joins_two_people():
    assert (
        _people(
            {
                "a_orders": [{"customer_phone": "0501234567"}],
                "b_newsletter": [{"email": "dana@example.com"}],
                "c_users": [{"email": "dana@example.com", "phone": "0501234567"}],
            }
        )
        == 1
    )


def test_a_gift_recipient_is_someone_else_and_empty_cells_are_no_one():
    assert (
        _people(
            {
                "orders": [
                    {
                        "customer_phone": "0501234567",
                        "gift_recipient_phone": "0529876543",
                    },
                    {"customer_phone": "", "gift_recipient_phone": None},
                ],
            }
        )
        == 2
    )


def test_no_table_loaded_is_a_failure_and_not_zero_people():
    with pytest.raises(LookupError):
        pca.count_people(MagicMock(), MetaData())


def test_the_real_tables_are_read_by_name():
    found = {f"{c.table.name}.{c.name}" for c in pca.contact_columns(Base.metadata)}
    assert {
        "users.email",
        "users.phone",
        "product_orders.customer_phone",
        "product_orders.gift_recipient_phone",
        "newsletter_subscribers.email",
        "registrations.phone",
        "producers.contact_email",
    } <= found
    assert not {name for name in found if name.endswith(("_hash", "verified", "token"))}


@pytest.fixture
def outside(monkeypatch):
    monkeypatch.setattr(pca.settings, "admin_email", ADMIN)
    monkeypatch.setattr(pca, "SessionLocal", MagicMock())
    with (
        patch("app.services.email.send_email") as send,
        patch.object(pca, "report_ops_alert") as ops,
    ):
        yield send, ops


@pytest.mark.parametrize(("people", "emails"), [(7_999, 0), (8_000, 1), (25_000, 1)])
def test_the_admin_hears_from_8000(outside, monkeypatch, people, emails):
    send, ops = outside
    monkeypatch.setattr(pca, "count_people", lambda _db: people)
    assert pca.check_people_count() == people
    assert (send.call_count, ops.call_count) == (emails, emails)
    if emails:
        assert send.call_args.args[0] == ADMIN
        assert f"{people:,}" in send.call_args.args[1]


def test_a_failed_count_says_only_what_kind_of_failure(outside, monkeypatch, caplog):
    send, ops = outside

    def broken(_db):
        raise ValueError("row of dana@example.com")

    monkeypatch.setattr(pca, "count_people", broken)
    with caplog.at_level(logging.DEBUG):
        assert pca.check_people_count() is None
    assert ops.call_args.args[3] == {"error": "ValueError"}
    assert "dana@example.com" not in caplog.text + repr(ops.call_args)
    send.assert_not_called()


@pytest.mark.parametrize("production", [True, False])
def test_registered_in_production_only(production):
    scheduler = MagicMock()
    with patch("app.services.outbound_guard.is_production", return_value=production):
        assert pca.register_people_count_check(scheduler) is production
    assert scheduler.add_job.called is production
