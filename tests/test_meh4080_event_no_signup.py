"""MEH-4080 — «בלי הרשמה»: an event the visitor simply comes to.

registration_method = "none" is valid on events only. It needs nothing from
the business (no phone, no link), and the site takes no sign-ups for it.
Workshops keep the four methods: a workshop has limited places.
"""

from datetime import date, timedelta

from app.models.models import Event, Experience, Registration, User
from app.utils.clock import israel_today
from conftest import auth_header, make_producer, make_user


def _owner(db, *, phone=None) -> User:
    producer = make_producer(db, status="approved")
    producer.phone = phone
    user = make_user(db, role="producer", email_verified=True)
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return user


def _payload(**kw):
    return {
        "title": "שוק איכרים ביום חמישי",
        "event_date": date(2099, 1, 1).isoformat(),
        "category": "שוק",
        "city": "חדרה",
    } | kw


def test_event_without_signup_is_created_even_with_no_phone(client, db):
    # No phone and no link: "none" has no prerequisite (method_problem).
    owner = _owner(db, phone=None)
    r = client.post(
        "/events",
        json=_payload(registration_method="none"),
        headers=auth_header(owner),
    )
    assert r.status_code == 201, r.text
    assert r.json()["registration_method"] == "none"
    ev = db.get(Event, r.json()["id"])
    assert ev.registration_method == "none"


def test_an_existing_event_can_switch_to_no_signup(client, db):
    owner = _owner(db)
    h = auth_header(owner)
    created = client.post("/events", json=_payload(), headers=h).json()
    assert created["registration_method"] == "site_form"
    r = client.put(
        f"/events/{created['id']}", json={"registration_method": "none"}, headers=h
    )
    assert r.status_code == 200, r.text
    assert r.json()["registration_method"] == "none"


def test_no_signup_event_takes_no_site_signups(client, db):
    owner = _owner(db)
    ev = Event(
        producer_id=owner.producer_id,
        title="שוק פתוח",
        event_date=israel_today() + timedelta(days=7),
        category="שוק",
        city="חדרה",
        is_active=True,
        registration_method="none",
    )
    db.add(ev)
    db.commit()
    r = client.post(
        f"/events/{ev.id}/registrations",
        json={"name": "דנה כהן", "phone": "052-7654321", "email": "dana@example.com"},
    )
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "registration_closed"
    assert db.query(Registration).count() == 0


def test_workshops_do_not_accept_no_signup(client, db):
    host = _owner(db, phone="050-1234567")
    ex = Experience(
        title="סדנת בישול טבעוני",
        description="סדנה מעשית לבישול טבעוני ביתי עם ירקות העונה",
        host_user_id=host.id,
        event_date=israel_today() + timedelta(days=7),
        location_type="home",
        city="בנימינה",
        status="approved",
        is_active=True,
        registration_method="site_form",
    )
    db.add(ex)
    db.commit()
    r = client.put(
        f"/experiences/{ex.id}",
        json={"registration_method": "none"},
        headers=auth_header(host),
    )
    assert r.status_code == 422
    db.refresh(ex)
    assert ex.registration_method == "site_form"


def test_unknown_method_is_still_refused_on_events(client, db):
    r = client.post(
        "/events",
        json=_payload(registration_method="nothing"),
        headers=auth_header(_owner(db)),
    )
    assert r.status_code == 422
