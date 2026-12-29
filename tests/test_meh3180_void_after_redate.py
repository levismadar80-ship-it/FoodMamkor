"""MEH-3180: a sign-up that took place stays counted when the business gives
the item a new date and then cancels, hides or deletes it.

Time passing is written as the item's day and the ledger row's day moving back
together, as they would stand on the morning after. Moving the date goes
through the real edit route.
"""

from datetime import time, timedelta

import pytest

from app.models.billing import BillableEvent
from app.models.billing_accounts import BillingStatement
from app.models.models import Registration
from app.services.date_rules import is_under_way
from app.utils.clock import utc_now, ISRAEL_TZ, israel_today
from conftest import auth_header
from test_meh2763_registrations import _event, _experience, _owner, _signup


@pytest.fixture(autouse=True)
def _no_emails(monkeypatch):
    from _queued_mail import route_queued_mail_to_senders

    import app.routers.registrations as routes

    route_queued_mail_to_senders(monkeypatch)
    for name in (
        "visitor_confirmation",
        "owner_new_registration",
        "owner_cancellation",
    ):
        monkeypatch.setattr(routes, f"send_{name}", lambda *a, **kw: None)


def _day(days: int):
    return israel_today() + timedelta(days=days)


class _Item:
    """One paid event or workshop with a sign-up, and the calls on it."""

    def __init__(self, client, db, kind):
        self.client, self.db = client, db
        self.owner = _owner(db)
        make, price = (
            (_event, {"price": 200})
            if kind == "events"
            else (_experience, {"price_per_person": 200})
        )
        self.item = make(db, self.owner, **price)
        self.path = f"/{kind}/{self.item.id}"
        self.sign_up("dana@example.com")

    def sign_up(self, email):
        r = self.client.post(f"{self.path}/registrations", json=_signup(email=email))
        assert r.status_code == 201, r.text

    def took_place_yesterday(self):
        self.item.event_date = _day(-1)
        self.db.query(BillableEvent).update({"item_date": _day(-1)})
        self.db.commit()

    def edit(self, **change):
        r = self.client.put(self.path, json=change, headers=auth_header(self.owner))
        assert r.status_code == 200, r.text

    def move_to(self, days):
        self.edit(event_date=_day(days).isoformat())

    def delete(self):
        r = self.client.delete(self.path, headers=auth_header(self.owner))
        assert r.status_code in (200, 204), r.text

    def hide(self):
        self.edit(is_active=False)

    def customer_cancels(self):
        reg = self.db.query(Registration).order_by(Registration.created_at).first()
        r = self.client.post(f"/registrations/{reg.cancel_token}/cancel")
        assert r.status_code == 200, r.text

    def rows(self):
        self.db.expire_all()
        rows = self.db.query(BillableEvent).order_by(BillableEvent.occurred_at)
        return [row.status for row in rows]


@pytest.fixture(params=["events", "experiences"])
def item(client, db, request):
    return _Item(client, db, request.param)


WAYS = ["delete", "hide", "customer_cancels"]


@pytest.mark.parametrize("way", WAYS)
def test_a_signup_that_took_place_stays_counted_after_a_new_date(item, way):
    item.took_place_yesterday()
    item.move_to(14)
    getattr(item, way)()
    assert item.rows() == ["counted"]


@pytest.mark.parametrize("way", WAYS)
def test_a_signup_moved_ahead_of_time_is_still_voided(item, way):
    item.move_to(14)
    getattr(item, way)()
    assert item.rows() == ["voided"]


def test_the_row_follows_an_item_that_is_brought_forward(item):
    item.move_to(1)
    item.db.expire_all()
    (row,) = item.db.query(BillableEvent).all()
    assert row.item_date == _day(1)


def test_only_the_signups_of_the_new_date_are_voided(item):
    item.took_place_yesterday()
    item.move_to(14)
    item.sign_up("noa@example.com")
    item.move_to(21)
    item.delete()
    assert item.rows() == ["counted", "voided"]


def test_a_signup_of_this_morning_stays_counted_after_a_new_date(item):
    # Held today: the row's day is today and the item's is another.
    item.item.event_date = _day(14)
    item.db.query(BillableEvent).update({"item_date": _day(0)})
    item.db.commit()
    item.delete()
    assert item.rows() == ["counted"]


def test_one_edit_that_moves_and_hides_an_item_ahead_of_time_voids_it(item):
    item.move_to(0)
    item.item.event_time = None
    item.db.commit()
    item.edit(event_date=_day(14).isoformat(), is_active=False)
    assert item.rows() == ["voided"]


# ---------- a workshop that repeats, with no listed dates ----------


def _repeating(client, db):
    item = _Item(client, db, "experiences")
    item.item.is_recurring = True
    item.took_place_yesterday()
    item.sign_up("noa@example.com")  # after the first day: no day is written
    return item


def _close_the_month(db, status):
    row = db.query(BillableEvent).filter(BillableEvent.item_date.is_(None)).one()
    month = row.occurred_at.astimezone(ISRAEL_TZ).date().replace(day=1)
    db.add(
        BillingStatement(
            producer_id=row.producer_id,
            producer_ref=row.producer_id,
            month=month,
            status=status,
            price_list_version=row.price_list_version,
            bookings=1,
            value_agorot=0,
            threshold_agorot=0,
            commission_agorot=0,
            subscription_fee_agorot=0,
            total_agorot=0,
            sent_at=utc_now(),
            dispute_until=_day(7),
        )
    )
    db.commit()


@pytest.mark.parametrize("way", ["delete", "hide"])
@pytest.mark.parametrize(
    "status, expected", [("sent", "voided"), ("due", "counted"), (None, "voided")]
)
def test_a_signup_with_no_day_can_be_called_off_until_its_month_is_closed(
    client, db, way, status, expected
):
    item = _repeating(client, db)
    if status:
        _close_the_month(db, status)
    getattr(item, way)()
    assert item.rows() == ["counted", expected]


def test_cancelling_a_workshop_voids_the_signups_of_tonights_date_together(client, db):
    host = _owner(db)
    late = {"date": _day(0).isoformat(), "time": "23:59"}
    ex = _experience(
        db,
        host,
        price_per_person=200,
        is_recurring=True,
        event_date=_day(-7),
        sessions=[late],
    )
    for name in ("a", "b"):
        r = client.post(
            f"/experiences/{ex.id}/registrations",
            json={
                **_signup(email=f"{name}@example.com"),
                "session_date": late["date"],
                "session_time": late["time"],
            },
        )
        assert r.status_code == 201, r.text
    client.delete(f"/experiences/{ex.id}", headers=auth_header(host))
    db.expire_all()
    rows = db.query(BillableEvent).all()
    assert [row.status for row in rows] == ["voided", "voided"]
    assert len({row.voided_at for row in rows}) == 1


@pytest.mark.parametrize("way", ["delete", "hide"])
def test_an_hour_moved_after_the_start_does_not_take_off_who_already_came(item, way):
    """Same day: it began in the morning, and in the evening the owner writes
    23:59 and deletes it."""
    item.move_to(0)
    item.item.event_time = "00:01"
    item.db.commit()
    item.edit(event_time="23:59")
    getattr(item, way)()
    assert item.rows() == ["counted"]


@pytest.mark.parametrize("way", ["delete", "hide"])
def test_an_event_moved_while_it_is_on_keeps_who_came(client, db, way):
    """MEH-4467 emails its guests as for an event still ahead. The bill does not:
    it started, so its bookings took place."""
    event = _Item(client, db, "events")
    event.move_to(0)
    event.item.event_time, event.item.end_time = time(0, 1), time(23, 59)
    db.commit()
    assert is_under_way(event.item)
    event.move_to(14)
    getattr(event, way)()
    assert event.rows() == ["counted"]


@pytest.mark.parametrize("way", ["hide", "delete"])
def test_a_repeating_workshop_taken_off_that_evening_keeps_who_came(client, db, way):
    """Its first day was today and it goes on next week, so it is still live."""
    workshop = _Item(client, db, "experiences")
    workshop.item.is_recurring = True
    workshop.item.event_date = israel_today()
    workshop.item.event_time = time(0, 0)
    db.query(BillableEvent).update({"item_date": israel_today()})
    db.commit()
    getattr(workshop, way)()
    assert workshop.rows() == ["counted"]
