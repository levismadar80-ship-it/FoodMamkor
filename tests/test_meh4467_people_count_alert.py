"""
Module:   test_meh4467_people_count_alert
Purpose:  The weekly count counts one person once, finds a new contact column by
          itself, warns from 8,000 people, and never lets an address out: not in
          the alert, not in the log of a failed count.
Related:  backend/app/services/people_count_alert.py
History:  MEH-4467 (creation).
"""

import logging
import re
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
)
from sqlalchemy.orm import Session

from app.database import Base
from app.models.utc_datetime import UtcDateTime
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


def test_a_phone_seen_before_its_email_is_one_person():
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


def test_two_emails_with_one_phone_are_two_people():
    assert (
        _people(
            {
                "users": [
                    {"email": "dana@example.com", "phone": "0501234567"},
                    {"email": "noa@example.com", "phone": "0501234567"},
                ]
            }
        )
        == 2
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
        "users.pending_email",
        "users.phone",
        "product_orders.customer_phone",
        "product_orders.gift_recipient_phone",
        "newsletter_subscribers.email",
        "registrations.phone",
        "producers.contact_email",
    } <= found


#: Text columns that sound like a contact and hold no email or phone.
NOT_A_CONTACT = {
    "billing_notices.resend_email_id",
    "billing_payment_requests.reminder_email_id",
    "billing_payment_requests.resend_email_id",
    "billing_statements.resend_email_id",
    "email_events.recipient_domain",
    "email_events.resend_email_id",
    "email_log.recipient_domain",
    "email_log.recipient_hash",
    "email_log.resend_email_id",
    "experiences.address",
    "marketing_whatsapp_days.phone_hash",
    "producer_locations.address",
    "producer_locations.private_pickup_address",
    "producer_order_settings.seller_address",
    "producers.address",
    "producers.email_opt_outs",
    "producers.secondary_phone_label",
    "producers.whatsapp_group",
    "product_order_no_show_tombstones.phone_hash",
    "product_order_repeats.delivery_address",
    "product_orders.asked_address",
    "product_orders.delivery_address",
    "product_orders.gift_recipient_name",
    "rescue_no_show_tombstones.email_hash",
    "users.email_verify_token",
    "users.pending_email_token",
}


def test_a_column_that_sounds_like_a_contact_is_counted_or_named_here():
    """A new contact column under another name fails here, instead of being left
    out of the count without a word."""
    sounds = re.compile("email|phone|whatsapp|address|recipient|msisdn|mobile")
    counted = set(pca.contact_columns(Base.metadata))
    left_out = {
        f"{table.name}.{column.name}"
        for table in Base.metadata.sorted_tables
        for column in table.columns
        if sounds.search(column.name)
        and column not in counted
        and not isinstance(column.type, (Boolean, DateTime, Integer, UtcDateTime))
    }
    assert left_out == NOT_A_CONTACT


def test_every_real_contact_column_can_be_read():
    engine = create_engine("sqlite://")
    copy = MetaData()
    tables: dict[str, list[str]] = {}
    for column in pca.contact_columns(Base.metadata):
        tables.setdefault(column.table.name, []).append(column.name)
    for name, columns in tables.items():
        Table(name, copy, *(Column(c, String) for c in columns))
    copy.create_all(engine)
    with Session(engine) as db:
        db.execute(
            copy.tables["producer_order_destinations"].insert(),
            [{"address": "orders@example.com"}, {"address": "972501234567"}],
        )
        assert pca.count_people(db) == 2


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


def test_a_failed_count_is_emailed_when_sentry_did_not_take_it(outside, monkeypatch):
    send, ops = outside
    ops.return_value = False
    monkeypatch.setattr(pca, "count_people", MagicMock(side_effect=ValueError("dana")))
    assert pca.check_people_count() is None
    assert send.call_args.args[0] == ADMIN
    assert "ValueError" in send.call_args.args[2]
    assert "dana" not in repr(send.call_args)


@pytest.mark.parametrize("production", [True, False])
def test_registered_in_production_only(production):
    scheduler = MagicMock()
    with patch("app.services.outbound_guard.is_production", return_value=production):
        assert pca.register_people_count_check(scheduler) is production
    assert scheduler.add_job.called is production
