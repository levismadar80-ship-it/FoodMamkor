"""Refs MEH-4467: the nightly deletes of services/retention_messages.py.

Each window is pinned by one row just inside it and one just outside. The
opt-out test pins the trap: «הסר» is read from a phone's LATEST message, so a
delete by age alone would opt her back in.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from conftest import make_producer, make_user

from app.models.admin_ops import InboundMessage, OutboundMessage
from app.models.catalog_sync import CatalogConnection, CatalogSyncRun
from app.models.engagement import ContactMessage, DeliveryWaitlistEntry, SearchQuery
from app.models.events import GroupBuy, GroupBuyWaitlist
from app.models.models import Event, Registration
from app.models.product_orders import ProductOrderPhoneCode
from app.services import product_order_device as device
from app.services.email_link_token import sign_link
from app.services import retention_messages
from app.services.retention_messages import MessagesPurge
from app.services.retention_purge import run_purge
from app.services.user_phone_verify import is_opted_out
from app.utils.clock import utc_now

NOW = datetime(2026, 9, 6, 10, 0, tzinfo=timezone.utc)
OPTED_OUT = "972501111111"
BACK_IN = "972502222222"
CHATTY = "972503333333"
TAPPED = "972504444444"


@pytest.fixture(autouse=True)
def _every_table_deletes(monkeypatch):
    """The windows are tested with no table waiting for a yes. The names that
    ship must be ones the code asks about: a typo there would delete."""
    assert retention_messages.COUNT_ONLY <= {"outbound_messages", "search_queries"}
    monkeypatch.setattr(retention_messages, "COUNT_ONLY", frozenset())


def _ago(days: int) -> datetime:
    return NOW - timedelta(days=days)


def _inbound(phone: str, body: str, days: int) -> InboundMessage:
    return InboundMessage(from_phone=phone, body=body, received_at=_ago(days))


def test_a_table_that_waits_for_a_yes_is_counted_and_keeps_every_row(db, monkeypatch):
    monkeypatch.setattr(retention_messages, "COUNT_ONLY", {"search_queries"})
    for days in (89, 91, 200):
        db.add(SearchQuery(query="לחם", results_count=1, searched_at=_ago(days)))
        db.add(
            OutboundMessage(
                to_phone=CHATTY, kind="t", status="delivered", created_at=_ago(days)
            )
        )
    db.commit()

    result = run_purge(db, today=NOW.date(), now=NOW)

    # The table on the list keeps all; the other one is deleted as usual.
    assert result.messages == MessagesPurge(
        outbound=3, waiting=(("search_queries", 2),)
    )
    assert db.query(SearchQuery).count() == 3
    assert db.query(OutboundMessage).count() == 0


def test_what_we_sent_and_what_was_written_to_us_leave_on_their_day(db):
    for days in (29, 31):
        db.add(
            OutboundMessage(
                to_phone=CHATTY, kind="t", status="delivered", created_at=_ago(days)
            )
        )
    for days in (364, 366):
        db.add(
            ContactMessage(
                name="א", email="a@example.com", message="ב", created_at=_ago(days)
            )
        )
    for days in (89, 91):
        db.add(SearchQuery(query="לחם", results_count=1, searched_at=_ago(days)))
    db.commit()

    result = run_purge(db, today=NOW.date(), now=NOW)

    assert result.messages == MessagesPurge(outbound=1, contact=1, searches=1)
    assert db.query(OutboundMessage.created_at).scalar() == _ago(29)
    assert db.query(ContactMessage.created_at).scalar() == _ago(364)
    assert db.query(SearchQuery.searched_at).scalar() == _ago(89)


def test_an_old_opt_out_still_holds_after_the_purge(db):
    db.add_all(
        [
            _inbound(OPTED_OUT, "שלום", 500),
            _inbound(OPTED_OUT, " הסר\n", 400),
            # She opted out and later wrote again: that is an opt-in.
            _inbound(BACK_IN, "הסר", 500),
            _inbound(BACK_IN, "אפשר לחזור לעדכן אותי", 400),
            _inbound(CHATTY, "שאלה", 366),
            _inbound(CHATTY, "עוד שאלה", 364),
            # A tap on a button of an older message is not an opt-in.
            _inbound(TAPPED, "הסר", 500),
            _inbound(TAPPED, "[button]", 400),
        ]
    )
    db.commit()

    result = run_purge(db, today=NOW.date(), now=NOW)

    assert result.messages.inbound == 5
    kept = {row.body.strip() for row in db.query(InboundMessage).all()}
    assert kept == {"הסר", "עוד שאלה"}
    assert is_opted_out(db, OPTED_OUT) is True
    assert is_opted_out(db, TAPPED) is True
    assert is_opted_out(db, BACK_IN) is False


def test_a_finished_or_a_year_old_wait_goes(db):
    producer = make_producer(db)

    def entry(
        city: str,
        notified: int | None,
        host: bool = False,
        link: int | None = None,
        asked: int = 364,
    ):
        return DeliveryWaitlistEntry(
            producer_id=producer.id,
            city=city,
            city_key=city,
            email="w@example.com",
            created_at=_ago(asked),
            notified_at=None if notified is None else _ago(notified),
            wants_to_host=host,
            host_confirm_sent_at=None if link is None else _ago(link),
        )

    db.add_all(
        [
            entry("told-old", 31),
            entry("told-new", 29),
            entry("waiting", None),
            entry("host", 31, host=True),
            # Told long ago, then offered to host: her link lives 7 days.
            entry("live-link", 31, link=6),
            entry("dead-link", 31, link=8),
            # /privacy: a year after the request at the latest, whoever she is.
            entry("waiting-a-year", None, asked=366),
            entry("host-a-year", 31, host=True, asked=366),
            entry("live-link-a-year", 31, link=6, asked=366),
        ]
    )
    user = make_user(db, email="gb@example.com")
    for title, days in (("closed", 31), ("recent", 29), ("open", -5)):
        group = GroupBuy(
            producer_id=producer.id,
            title=title,
            product_name="שמן זית",
            price_per_unit_regular=Decimal("50"),
            price_per_unit_group=Decimal("40"),
            min_participants=2,
            deadline=_ago(days),
        )
        db.add(group)
        db.flush()
        db.add(GroupBuyWaitlist(group_buy_id=group.id, user_id=user.id))
    db.commit()

    result = run_purge(db, today=NOW.date(), now=NOW)

    assert result.messages == MessagesPurge(delivery_waits=5, group_buy_waits=1)
    cities = {c for (c,) in db.query(DeliveryWaitlistEntry.city)}
    assert cities == {"told-new", "waiting", "host", "live-link"}
    left = db.query(GroupBuy.title).join(
        GroupBuyWaitlist, GroupBuyWaitlist.group_buy_id == GroupBuy.id
    )
    assert {t for (t,) in left} == {"recent", "open"}
    assert db.query(GroupBuy).count() == 3  # CONTROL: the group buys stay


def test_a_connection_keeps_its_newest_good_run(db):
    producer = make_producer(db)
    conn = CatalogConnection(
        producer_id=producer.id,
        kind="sheet",
        source_url="https://docs.google.com/spreadsheets/d/x",
        source_key="x",
        is_primary=True,
        status="active",
        consent_at=NOW,
    )
    db.add(conn)
    db.flush()
    for days, outcome in ((300, "ok"), (200, "ok"), (100, "error"), (10, "error")):
        db.add(
            CatalogSyncRun(
                connection_id=conn.id,
                started_at=_ago(days),
                finished_at=_ago(days),
                outcome=outcome,
            )
        )
    # Still open: it holds the connection's «one run at a time» place.
    db.add(CatalogSyncRun(connection_id=conn.id, started_at=_ago(95)))
    db.commit()

    result = run_purge(db, today=NOW.date(), now=NOW)

    assert result.messages.sync_runs == 2
    ages = {(NOW - s).days for (s,) in db.query(CatalogSyncRun.started_at)}
    assert ages == {200, 95, 10}


def test_an_order_phone_code_goes_a_day_after_it_expires(db):
    for hours in (23, 25):
        db.add(
            ProductOrderPhoneCode(
                phone=CHATTY,
                code_hash=f"{hours:064d}",
                expires_at=NOW - timedelta(hours=hours),
                created_at=NOW - timedelta(hours=hours),
            )
        )
    db.commit()

    result = run_purge(db, today=NOW.date(), now=NOW)

    assert result.otps_deleted == 1
    assert db.query(ProductOrderPhoneCode.code_hash).scalar() == f"{23:064d}"


def test_a_spent_code_stays_while_it_proves_the_guests_device(db):
    # The row IS the 30-day proof behind the guest's cookie (MEH-3684): gone
    # early, a remembered guest is asked for a new WhatsApp code.
    now = utc_now()
    rows = {}
    for days in (2, 29, 31):
        spent = now - timedelta(days=days)
        rows[days] = ProductOrderPhoneCode(
            phone=CHATTY,
            code_hash=f"{days:064d}",
            expires_at=spent + timedelta(minutes=10),
            created_at=spent,
            used_at=spent,
        )
        db.add(rows[days])
    db.commit()
    cookies = {d: sign_link(device._SCOPE, str(row.id)) for d, row in rows.items()}

    result = run_purge(db, now=now)

    assert result.otps_deleted == 1
    db.expire_all()
    proven = {d: device.proves(db, cookie, CHATTY) for d, cookie in cookies.items()}
    assert proven == {2: True, 29: True, 31: False}
    assert db.query(ProductOrderPhoneCode).count() == 2


def _contacts(db, *, old: int, new: int) -> None:
    for i in range(old + new):
        db.add(
            ContactMessage(
                name="דנה",
                email=f"d{i}@example.com",
                message="שלום",
                created_at=_ago(400 if i < old else 5),
            )
        )
    db.commit()


@pytest.mark.parametrize(
    ("old", "new", "released", "left"),
    [
        pytest.param(100, 50, False, 150, id="most of the table: held"),
        pytest.param(99, 1, False, 1, id="a small night, however large its share"),
        pytest.param(100, 200, False, 200, id="exactly a third: runs"),
        pytest.param(100, 50, True, 50, id="released by a person: runs"),
    ],
)
def test_a_night_that_passes_the_ceiling_deletes_nothing_and_says_so(  # noqa: PLR0913
    db, monkeypatch, old, new, released, left
):
    alerts = []
    monkeypatch.setattr(
        retention_messages, "report_ops_alert", lambda *a: alerts.append(a)
    )
    if released:
        monkeypatch.setattr(
            retention_messages, "CEILING_RELEASED", frozenset({"contact_messages"})
        )
    _contacts(db, old=old, new=new)

    run_purge(db, today=NOW.date(), now=NOW)

    assert db.query(ContactMessage).count() == left
    held = left == old + new
    assert [(a[0], a[1], a[3]) for a in alerts] == (
        [("purge-held", "contact_messages", {"rows_due": old, "rows_total": old + new})]
        if held
        else []
    )


def test_a_wrong_clock_does_not_empty_the_signups(db, monkeypatch):
    """The clock a year ahead makes every sign-up look finished: the kind of
    fault the ceiling is for. The other tables of the run still go on."""
    alerts = []
    monkeypatch.setattr(
        retention_messages, "report_ops_alert", lambda *a: alerts.append(a[1])
    )
    producer = make_producer(db)
    event = Event(
        producer_id=producer.id,
        title="סיור",
        category="tour",
        event_date=(NOW + timedelta(days=7)).date(),
    )
    db.add(event)
    db.flush()
    for i in range(120):
        db.add(
            Registration(
                name="דנה",
                phone="0527654321",
                email=f"d{i}@example.com",
                cancel_token=f"t{i}",
                event_id=event.id,
            )
        )
    db.add(SearchQuery(query="לחם", results_count=1, searched_at=_ago(1)))
    db.commit()
    later = NOW + timedelta(days=365)

    run_purge(db, today=later.date(), now=later)

    assert db.query(Registration).count() == 120
    assert alerts == ["registrations"]
    assert db.query(SearchQuery).count() == 0
