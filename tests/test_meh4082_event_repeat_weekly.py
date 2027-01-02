"""MEH-4082 — «האירוע חוזר כל שבוע»: one save makes one event per week.

POST /events (and the admin's POST /admin/producers/{id}/events, the same
writer) takes `repeat_weekly_until`. Each week is its own row, so one week
can be edited or cancelled alone. All or nothing: a refusal creates none.
"""

from datetime import timedelta

from app.limits import MAX_UPCOMING_EVENTS
from app.models.models import Event
from app.utils.clock import israel_today
from conftest import auth_header, make_producer, make_user


def _owner(db):
    producer = make_producer(db, status="approved")
    producer.phone = "050-1234567"
    user = make_user(db, role="producer", email_verified=True)
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return user


def _payload(start, **kw):
    return {
        "title": "שוק איכרים ביום חמישי",
        "event_date": start.isoformat(),
        "event_time": "16:00:00",
        "category": "שוק",
        "city": "חדרה",
        "registration_method": "none",
    } | kw


def _rows(db, producer_id):
    return (
        db.query(Event)
        .filter(Event.producer_id == producer_id)
        .order_by(Event.event_date)
        .all()
    )


def test_one_event_per_week_until_the_last_date_inclusive(client, db):
    owner = _owner(db)
    start = israel_today() + timedelta(days=3)
    r = client.post(
        "/events",
        json=_payload(
            start, repeat_weekly_until=(start + timedelta(weeks=3)).isoformat()
        ),
        headers=auth_header(owner),
    )
    assert r.status_code == 201, r.text
    rows = _rows(db, owner.producer_id)
    assert [e.event_date for e in rows] == [
        start + timedelta(weeks=k) for k in range(4)
    ]
    assert {str(e.event_time)[:5] for e in rows} == {"16:00"}
    assert {e.title for e in rows} == {"שוק איכרים ביום חמישי"}
    assert {e.registration_method for e in rows} == {"none"}
    # The answer is the first week's event.
    assert r.json()["event_date"] == start.isoformat()
    assert r.json()["repeat_count"] == 4


def test_a_last_date_between_weeks_stops_at_the_week_before(client, db):
    owner = _owner(db)
    start = israel_today() + timedelta(days=3)
    client.post(
        "/events",
        json=_payload(
            start, repeat_weekly_until=(start + timedelta(days=17)).isoformat()
        ),
        headers=auth_header(owner),
    )
    assert len(_rows(db, owner.producer_id)) == 3  # day 0, 7, 14


def test_without_a_last_date_it_is_one_event(client, db):
    owner = _owner(db)
    r = client.post(
        "/events",
        json=_payload(israel_today() + timedelta(days=3)),
        headers=auth_header(owner),
    )
    assert r.status_code == 201
    assert r.json()["repeat_count"] == 1
    assert len(_rows(db, owner.producer_id)) == 1


def test_last_date_not_after_the_event_is_refused(client, db):
    owner = _owner(db)
    start = israel_today() + timedelta(days=3)
    for until in (start, start - timedelta(days=1)):
        r = client.post(
            "/events",
            json=_payload(start, repeat_weekly_until=until.isoformat()),
            headers=auth_header(owner),
        )
        assert r.status_code == 422
        assert r.json()["detail"]["code"] == "repeat_until_not_after_start"
        assert (
            r.json()["detail"]["message"]
            == "התאריך האחרון צריך להיות אחרי תאריך האירוע."
        )
    assert _rows(db, owner.producer_id) == []


def test_more_than_26_weeks_is_refused_26_is_fine(client, db):
    owner = _owner(db)
    start = israel_today() + timedelta(days=3)
    r = client.post(
        "/events",
        json=_payload(
            start, repeat_weekly_until=(start + timedelta(weeks=26, days=1)).isoformat()
        ),
        headers=auth_header(owner),
    )
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "repeat_too_long"
    assert r.json()["detail"]["message"] == "אפשר לבחור עד 26 שבועות מתאריך האירוע."
    assert _rows(db, owner.producer_id) == []

    r = client.post(
        "/events",
        json=_payload(
            start, repeat_weekly_until=(start + timedelta(weeks=26)).isoformat()
        ),
        headers=auth_header(owner),
    )
    assert r.status_code == 201, r.text
    assert len(_rows(db, owner.producer_id)) == 27


def test_going_over_the_upcoming_cap_creates_nothing(client, db):
    owner = _owner(db)
    start = israel_today() + timedelta(days=3)
    h = auth_header(owner)
    # 5 upcoming already; 26 more would make 31 > 30.
    client.post(
        "/events",
        json=_payload(
            start, repeat_weekly_until=(start + timedelta(weeks=4)).isoformat()
        ),
        headers=h,
    )
    assert len(_rows(db, owner.producer_id)) == 5
    later = start + timedelta(days=1)
    r = client.post(
        "/events",
        json=_payload(
            later, repeat_weekly_until=(later + timedelta(weeks=25)).isoformat()
        ),
        headers=h,
    )
    assert r.status_code == 409
    assert r.json()["detail"] == (
        f"אפשר עד {MAX_UPCOMING_EVENTS} אירועים עתידיים, וזה יעבור את המספר. "
        "בחרו תאריך אחרון מוקדם יותר."
    )
    assert len(_rows(db, owner.producer_id)) == 5
    # Exactly up to the cap is fine: 5 + 25 = 30.
    r = client.post(
        "/events",
        json=_payload(
            later, repeat_weekly_until=(later + timedelta(weeks=24)).isoformat()
        ),
        headers=h,
    )
    assert r.status_code == 201, r.text
    assert len(_rows(db, owner.producer_id)) == MAX_UPCOMING_EVENTS


def test_followers_get_one_alert_not_one_per_week(client, db, monkeypatch):
    calls = []
    import app.services.alert_sends as alerts

    monkeypatch.setattr(alerts, "fire_alerts", lambda *a, **k: calls.append(a))
    owner = _owner(db)
    start = israel_today() + timedelta(days=3)
    client.post(
        "/events",
        json=_payload(
            start, repeat_weekly_until=(start + timedelta(weeks=5)).isoformat()
        ),
        headers=auth_header(owner),
    )
    assert len(_rows(db, owner.producer_id)) == 6
    assert len(calls) == 1


def test_an_admin_creates_the_weeks_for_a_business(client, db):
    producer = make_producer(db, status="approved")
    admin = make_user(db, role="admin", email="admin-4082@example.com")
    start = israel_today() + timedelta(days=3)
    r = client.post(
        f"/admin/producers/{producer.id}/events",
        json=_payload(
            start,
            repeat_weekly_until=(start + timedelta(weeks=2)).isoformat(),
            owner_consent=True,
        ),
        headers=auth_header(admin),
    )
    assert r.status_code == 201, r.text
    assert len(_rows(db, producer.id)) == 3


def test_an_edit_cannot_repeat(client, db):
    owner = _owner(db)
    h = auth_header(owner)
    start = israel_today() + timedelta(days=3)
    ev = client.post("/events", json=_payload(start), headers=h).json()
    r = client.put(
        f"/events/{ev['id']}",
        json={"repeat_weekly_until": (start + timedelta(weeks=3)).isoformat()},
        headers=h,
    )
    # EventUpdate has no such field: the key is ignored, nothing is added.
    assert r.status_code == 200
    assert len(_rows(db, owner.producer_id)) == 1


def test_past_and_cancelled_events_do_not_count_toward_the_cap(client, db):
    # 29 past (active) + 29 upcoming cancelled: none of them is upcoming, so a
    # 2-week repeat fits. Counting either group would make 31 > 30.
    owner = _owner(db)
    today = israel_today()
    for k in range(29):
        for day, active in (
            (today - timedelta(days=k + 1), True),
            (today + timedelta(days=k + 1), False),
        ):
            db.add(
                Event(
                    producer_id=owner.producer_id,
                    title="שוק ישן",
                    event_date=day,
                    category="שוק",
                    city="חדרה",
                    is_active=active,
                    registration_method="none",
                )
            )
    db.commit()
    start = today + timedelta(days=3)
    r = client.post(
        "/events",
        json=_payload(
            start, repeat_weekly_until=(start + timedelta(weeks=1)).isoformat()
        ),
        headers=auth_header(owner),
    )
    assert r.status_code == 201, r.text
    assert r.json()["repeat_count"] == 2
