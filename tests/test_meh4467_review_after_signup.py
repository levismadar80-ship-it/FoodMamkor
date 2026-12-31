"""A sign-up to an event or a workshop that took place opens a first review.

Before: the review gate took a click, an invite link or a received order. Who
signed up on the site and came to a workshop got a 403 telling her to contact
the business first.
"""

import uuid
from datetime import timedelta

import pytest

from app.models.models import Event, ProducerReview, Registration
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_user
from test_meh2763_registrations import _event, _experience, _owner

EMAIL = "dana@example.com"


def _yesterday():
    return israel_today() - timedelta(days=1)


def _signed_up(db, item, **kw):
    column = "event_id" if isinstance(item, Event) else "experience_id"
    values = {"email": EMAIL, "status": "registered", **kw}
    db.add(
        Registration(
            name="דנה כהן",
            phone="0527654321",
            cancel_token=uuid.uuid4().hex,
            **{column: item.id},
            **values,
        )
    )
    db.commit()


def _write(client, producer_id, user):
    return client.post(
        f"/producers/{producer_id}/reviews",
        json={"stars": 5, "body": "סדנה מעולה, למדנו המון"},
        headers=auth_header(user),
    )


def _form_opens(client, producer_id, user):
    page = client.get(f"/producers/{producer_id}/reviews", headers=auth_header(user))
    return page.json()["can_write_first"]


@pytest.fixture
def owner(db):
    return _owner(db)


@pytest.fixture
def buyer(db):
    return make_user(db, email=EMAIL)


def _past_event(db, owner):
    return _event(db, owner, event_date=_yesterday())


def _past_workshop(db, owner):
    return _experience(db, owner, event_date=_yesterday())


@pytest.mark.parametrize("item", [_past_event, _past_workshop])
@pytest.mark.parametrize("times", [1, 2])
def test_a_past_signup_opens_the_review(client, db, owner, buyer, item, times):
    for _ in range(times):
        _signed_up(db, item(db, owner))
    assert _form_opens(client, owner.producer_id, buyer) is True

    r = _write(client, owner.producer_id, buyer)
    assert r.status_code in (200, 201), r.text
    assert r.json()["ordered_here"] is False  # a sign-up is not an order
    assert db.query(ProducerReview).one().source == "signup"


def test_the_email_is_matched_whatever_its_case(client, db, owner, buyer):
    _signed_up(db, _past_event(db, owner), email="Dana@Example.com")
    assert _form_opens(client, owner.producer_id, buyer) is True


def test_a_past_date_of_a_recurring_workshop_counts(client, db, owner, buyer):
    workshop = _experience(db, owner, is_recurring=True)
    _signed_up(db, workshop, session_date=_yesterday())
    assert _form_opens(client, owner.producer_id, buyer) is True


@pytest.mark.parametrize(
    ("days", "signup"),
    [
        (-1, {"status": "cancelled"}),
        (-1, {"status": "waitlisted"}),
        (-1, {"status": "interested"}),
        (-1, {"email": "other@example.com"}),
        (0, {}),
        (1, {}),
        (None, {}),
    ],
)
def test_what_is_not_a_proof(client, db, owner, buyer, days, signup):
    """`days` from today; None = nobody signed up at all."""
    if days is not None:
        day = israel_today() + timedelta(days=days)
        _signed_up(db, _event(db, owner, event_date=day), **signup)
    assert _form_opens(client, owner.producer_id, buyer) is False
    assert _write(client, owner.producer_id, buyer).status_code == 403


def test_a_recurring_workshop_with_no_date_is_not_a_proof(client, db, owner, buyer):
    """Its own event_date is a placeholder: nothing says it took place."""
    _signed_up(db, _experience(db, owner, event_date=_yesterday(), is_recurring=True))
    assert _form_opens(client, owner.producer_id, buyer) is False


def test_a_rejected_workshop_is_not_a_proof(client, db, owner, buyer):
    _signed_up(db, _experience(db, owner, event_date=_yesterday(), status="rejected"))
    assert _form_opens(client, owner.producer_id, buyer) is False


def test_the_business_cannot_block_a_review_by_marking_no_show(
    client, db, owner, buyer
):
    _signed_up(db, _past_event(db, owner), attendance="no_show")
    assert _form_opens(client, owner.producer_id, buyer) is True


def test_a_signup_at_another_business_is_not_a_proof(client, db, owner, buyer):
    other = _owner(db)
    _signed_up(db, _past_event(db, other))
    _signed_up(db, _past_workshop(db, other))
    assert _form_opens(client, owner.producer_id, buyer) is False
    assert _form_opens(client, other.producer_id, buyer) is True


def test_an_unverified_address_is_not_a_proof(client, db, owner):
    """Anyone can type an address when opening an account."""
    stranger = make_user(db, email=EMAIL, email_verified=False)
    _signed_up(db, _past_event(db, owner))
    assert _form_opens(client, owner.producer_id, stranger) is False
    assert _write(client, owner.producer_id, stranger).status_code == 403
