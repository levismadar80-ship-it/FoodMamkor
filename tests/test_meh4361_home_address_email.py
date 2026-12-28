"""MEH-4361 (Sapir 06/12, «כן, רק במייל»): a registered visitor's emails for
a home experience carry the full address, so she knows where to come. A
waitlisted visitor (her waitlist confirmation, a place offer) gets the city
only, and so does the public page (MEH-1417).

`registrant_message` builds the reminder, the «המועד השתנה» and the
cancellation emails; the waitlist offer goes through the same `_message`."""

import secrets
from datetime import timedelta

import pytest

from app.models import Experience, Registration
from app.services.booking_cancellations import registrant_message
from app.utils.clock import israel_today
from conftest import make_user

STREET = "רחוב הדקל 5"
CITY = "בנימינה-גבעת עדה"


def _experience(db, *, location_type="home", address=STREET) -> Experience:
    host = make_user(db, role="user", email_verified=True)
    ex = Experience(
        title="סדנת בישול טבעוני",
        description="סדנה מעשית לבישול טבעוני ביתי עם ירקות העונה",
        host_user_id=host.id,
        event_date=israel_today() + timedelta(days=1),
        location_type=location_type,
        address=address,
        city=CITY,
        status="approved",
        is_active=True,
        registration_method="site_form",
    )
    db.add(ex)
    db.commit()
    db.refresh(ex)
    return ex


def _reg(db, ex: Experience, status: str) -> Registration:
    reg = Registration(
        experience_id=ex.id,
        name="דנה כהן",
        phone="052-7654321",
        email="dana@example.com",
        status=status,
        party_size=1,
        cancel_token=secrets.token_urlsafe(16),
    )
    db.add(reg)
    db.commit()
    db.refresh(reg)
    return reg


@pytest.mark.parametrize(
    ("location_type", "status", "address", "place"),
    [
        ("home", "registered", STREET, f"{STREET}, {CITY}"),
        ("home", "waitlisted", STREET, CITY),
        ("public", "waitlisted", STREET, f"{STREET}, {CITY}"),
        ("home", "registered", None, CITY),
    ],
    ids=["home-registered", "home-waitlisted", "public-waitlisted", "home-no-address"],
)
def test_place_in_the_registrant_email(db, location_type, status, address, place):
    ex = _experience(db, location_type=location_type, address=address)
    assert registrant_message(_reg(db, ex, status), ex).place == place


def test_waitlist_place_offer_gives_the_city_only(db):
    from app.services.registration_waitlist import offer_next

    ex = _experience(db)
    _reg(db, ex, "waitlisted")
    found = offer_next(db, ex)
    assert found is not None
    assert found[0][1].place == CITY


def test_public_experience_page_keeps_the_city_only(client, db):
    ex = _experience(db)
    body = client.get(f"/experiences/{ex.id}").json()
    assert STREET not in str(body)
