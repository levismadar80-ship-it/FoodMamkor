"""Sapir 28/12/2026 — the events of a town as a calendar a phone subscribes to.

The feed is public and the same for everyone. What must hold: only what a
visitor sees on /events is in it, a cancelled event leaves it, and the hour is
right in winter and in summer.
"""

from datetime import date, time, timedelta

import pytest

from app.models.models import Event
from app.utils.clock import israel_today
from conftest import make_producer

FEED = "/events/calendar.ics"


def _event(db, producer, **over):
    row = Event(
        **{
            "producer_id": producer.id,
            "title": "קטיף הדרים",
            "event_date": israel_today() + timedelta(days=3),
            "category": "שוק",
            "city": "חיפה",
            **over,
        }
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _body(client, city=None) -> str:
    res = client.get(FEED, params={"city": city} if city else {})
    assert res.status_code == 200, res.text
    assert res.headers["content-type"].startswith("text/calendar")
    return res.text.replace("\r\n ", "")


@pytest.fixture
def producer(db):
    return make_producer(db, status="approved")


def test_a_town_gets_its_own_events_and_no_town_gets_all(client, db, producer):
    _event(db, producer, title="קטיף הדרים", city="חיפה")
    _event(db, producer, title="ערב גבינות", city="תל אביב")

    town = _body(client, "חיפה")
    assert "SUMMARY:קטיף הדרים" in town
    assert "ערב גבינות" not in town
    assert "X-WR-CALNAME:אירועים בחיפה" in town
    assert _body(client).count("BEGIN:VEVENT") == 2


def test_a_town_with_nothing_is_a_valid_empty_calendar(client, db):
    body = _body(client, "אילת")
    assert body.startswith("BEGIN:VCALENDAR\r\n")
    assert body.endswith("END:VCALENDAR\r\n")
    assert "BEGIN:VEVENT" not in body


def test_past_cancelled_and_unapproved_are_not_in_it(client, db, producer):
    _event(db, producer, event_date=israel_today() - timedelta(days=1))
    _event(db, producer, is_active=False)
    _event(db, make_producer(db, status="pending"))
    assert "BEGIN:VEVENT" not in _body(client)


def test_today_is_in_it(client, db, producer):
    _event(db, producer, event_date=israel_today())
    assert "BEGIN:VEVENT" in _body(client)


@pytest.mark.parametrize(
    ("day", "start", "end"),
    [
        (date(2098, 1, 15), "20980115T160000Z", "20980115T180000Z"),
        (date(2098, 7, 15), "20980715T150000Z", "20980715T170000Z"),
    ],
)
def test_the_hour_is_israels_in_winter_and_in_summer(
    client, db, producer, day, start, end
):
    _event(db, producer, event_date=day, event_time=time(18), end_time=time(20))
    body = _body(client)
    assert f"DTSTART:{start}" in body
    assert f"DTEND:{end}" in body


def test_an_event_with_no_hour_is_a_whole_day(client, db, producer):
    _event(db, producer, event_date=date(2098, 1, 31))
    body = _body(client)
    assert "DTSTART;VALUE=DATE:20980131" in body
    assert "DTEND;VALUE=DATE:20980201" in body


def test_owner_text_cannot_add_lines_and_the_entry_links_to_the_page(
    client, db, producer
):
    row = _event(db, producer, title="שוק\r\nBEGIN:VEVENT", location="רחוב, 5")
    body = _body(client)
    assert body.count("\r\nBEGIN:VEVENT\r\n") == 1
    assert "LOCATION:רחוב\\, 5\\, חיפה" in body
    assert f"/events/{row.id}\r\n" in body


def test_head_answers_and_a_very_long_town_is_refused(client, db):
    assert client.head(FEED).status_code == 200
    assert client.get(FEED, params={"city": "א" * 81}).status_code == 422
