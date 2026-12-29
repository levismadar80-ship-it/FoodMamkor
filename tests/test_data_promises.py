"""The nightly promise check (services/data_promises.py): each check is red on
rows that break its promise and quiet on rows that keep it; the run is read
only; the alert carries page ids and counts, never a person's details."""

from __future__ import annotations

import uuid
from datetime import datetime, time, timedelta

import pytest
from sqlalchemy.exc import InternalError

from app.models.models import Event, Experience, GroupBuy, GroupBuyCommit, Registration
from app.services import data_promises as dp
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from tests.conftest import make_user
from tests.test_meh2763_registrations import _owner

TODAY = israel_today()


def _event(db, owner, *, days=7, cap=2, **kw):
    ev = Event(
        producer_id=owner.producer_id,
        title="יום פתוח במשק",
        event_date=TODAY + timedelta(days=days),
        category="שוק",
        city="חדרה",
        is_active=kw.pop("is_active", True),
        registration_method="site_form",
        max_participants=cap,
        **kw,
    )
    db.add(ev)
    db.commit()
    return ev


def _workshop(db, owner, *, days=7, cap=2):
    ex = Experience(
        title="סדנת לחם מחמצת",
        description="סדנה מעשית ללחם מחמצת עם קמח מקומי ותנור ביתי",
        host_user_id=owner.id,
        event_date=TODAY + timedelta(days=days),
        location_type="home",
        city="חדרה",
        status="approved",
        is_active=True,
        participants_count=0,
        registration_method="site_form",
        max_participants=cap,
    )
    db.add(ex)
    db.commit()
    return ex


def _signup(db, item, *, status="registered", party=1, ago=timedelta(days=3), **kw):
    column = "event_id" if isinstance(item, Event) else "experience_id"
    reg = Registration(
        name="דנה כהן",
        phone="0501234567",
        email=f"r{uuid.uuid4().hex[:8]}@example.com",
        cancel_token=uuid.uuid4().hex,
        status=status,
        party_size=party,
        created_at=utc_now() - ago,
        **{column: item.id},
        **kw,
    )
    db.add(reg)
    db.commit()
    return reg


@pytest.fixture
def owner(db):
    return _owner(db)


@pytest.mark.parametrize("make", [_event, _workshop], ids=["event", "workshop"])
def test_over_the_limit(db, owner, make):
    item = make(db, owner, cap=2)
    _signup(db, item, party=2)
    assert dp.over_the_limit(db, TODAY).count == 0
    _signup(db, item)
    found = dp.over_the_limit(db, TODAY)
    assert (found.count, found.item_ids) == (1, [str(item.id)])


def test_over_the_limit_skips_a_past_date(db, owner):
    item = _event(db, owner, days=-1, cap=1)
    _signup(db, item)
    _signup(db, item)
    assert dp.over_the_limit(db, TODAY).count == 0


def test_free_place_not_offered(db, owner):
    """Bug 25's shape: a place is free, someone fits, nobody was told."""
    item = _event(db, owner, cap=2)
    _signup(db, item)
    waiting = _signup(db, item, status="waitlisted")
    found = dp.free_place_not_offered(db, TODAY)
    assert (found.count, found.item_ids) == (1, [str(item.id)])
    waiting.waitlist_offered_at = utc_now() - timedelta(hours=2)
    db.commit()
    assert dp.free_place_not_offered(db, TODAY).count == 0


def test_a_standing_offer_waits_its_24_hours(db, owner):
    """The first in line was told 2 h ago: the next one waits. A day later the
    place is still free and the next in line was never told."""
    item = _event(db, owner, cap=2)
    _signup(db, item)
    first = _signup(db, item, status="waitlisted")
    first.waitlist_offered_at = utc_now() - timedelta(hours=2)
    db.commit()
    _signup(db, item, status="waitlisted")
    assert dp.free_place_not_offered(db, TODAY).count == 0
    first.waitlist_offered_at = utc_now() - dp.OFFER_STANDS - timedelta(hours=1)
    db.commit()
    assert dp.free_place_not_offered(db, TODAY).count == 1


@pytest.mark.parametrize(
    ("party", "ago", "outside"),
    [
        (2, timedelta(days=3), 0),
        (1, timedelta(minutes=5), 0),
        (1, timedelta(days=3), 1),
    ],
    ids=["party-too-big", "just-joined", "outside-took-it"],
)
def test_free_place_not_offered_quiet_cases(db, owner, party, ago, outside):
    item = _event(db, owner, cap=2, participants_count=outside)
    _signup(db, item)
    _signup(db, item, status="waitlisted", party=party, ago=ago)
    assert dp.free_place_not_offered(db, TODAY).count == 0


def test_reminder_missing(db, owner):
    """Bug 13's shape: stamped for the old date, nothing for today's."""
    item = _event(db, owner, days=0)
    eve_evening = datetime.combine(
        TODAY - timedelta(days=1), time(17, 0), tzinfo=ISRAEL_TZ
    )
    _signup(db, item, reminder_sent_at=eve_evening)
    assert dp.reminder_missing(db, TODAY).count == 0
    old = _signup(db, item, reminder_sent_at=eve_evening - timedelta(days=4))
    _signup(db, item)
    assert dp.reminder_missing(db, TODAY).count == 2
    old.status = "cancelled"
    db.commit()
    assert dp.reminder_missing(db, TODAY).count == 1


def test_reminder_not_owed_to_a_late_signup(db, owner):
    item = _event(db, owner, days=0)
    _signup(db, item, ago=timedelta(hours=1))
    assert dp.reminder_missing(db, TODAY).count == 0


def test_group_buy_over_the_limit(db, owner):
    gb = GroupBuy(
        producer_id=owner.producer_id,
        title="רכש שמן זית",
        product_name="שמן זית",
        price_per_unit_regular=80,
        price_per_unit_group=60,
        min_participants=1,
        max_participants=1,
        deadline=utc_now() + timedelta(days=5),
    )
    db.add(gb)
    db.commit()
    for _ in range(2):
        db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=make_user(db).id, quantity=1))
        db.commit()
    found = dp.group_buy_over_the_limit(db, TODAY)
    assert (found.count, found.item_ids) == (1, [str(gb.id)])
    gb.max_participants = 2
    db.commit()
    assert dp.group_buy_over_the_limit(db, TODAY).count == 0


def test_clean_data_reports_nothing(db, owner):
    item = _event(db, owner, cap=3)
    _signup(db, item)
    assert dp.check_promises(db, TODAY) == []


def test_the_run_refuses_any_write(db, owner):
    """The job's own session: a write inside it is refused by Postgres."""
    item = _event(db, owner, cap=1)
    db.execute(dp.text("SET TRANSACTION READ ONLY"))
    item.title = "שונה"
    with pytest.raises(InternalError, match="read-only transaction"):
        db.flush()
    db.rollback()


def test_alert_names_pages_not_people(db, owner, monkeypatch):
    item = _event(db, owner, cap=1)
    reg = _signup(db, item)
    _signup(db, item)
    sent = []
    monkeypatch.setattr(dp, "report_ops_alert", lambda *a: sent.append(a) or True)
    dp.report_broken(dp.run_in_read_only(db, TODAY))
    assert [(kind, key) for kind, key, _m, _x in sent] == [
        (dp.ALERT_KIND, "signups_over_the_limit")
    ]
    flat = repr(sent)
    assert str(item.id) in flat
    for private in (reg.name, reg.email, reg.phone, str(reg.id)):
        assert private not in flat
