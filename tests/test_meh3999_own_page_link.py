"""MEH-3999 — an owner cannot point «אתר» / the order form back at Mehamakor.

Ariel Power saved her own Mehamakor page as her website: the button reopened
the page the customer was already on. PUT /producers/me now refuses a NEW
Mehamakor link in those fields; a value already stored still saves (no
business is locked out of its contact card), and the admin PUT is untouched.
"""

import pytest

from app.services.own_page_link import is_mehamakor_link
from tests.conftest import auth_header, make_producer, make_user

SELF_LINK = "https://mehamakor.co.il/he/producer/ariel-power"


def _owner(db, **producer_fields):
    producer = make_producer(db, name="חוות קישור")
    for k, v in producer_fields.items():
        setattr(producer, k, v)
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (SELF_LINK, True),
        ("www.mehamakor.co.il/he", True),
        ("https://staging.mehamakor.co.il/x", True),
        ("mehamakor.online", True),
        ("https://ariel-power.co.il", False),
        ("https://notmehamakor.co.il", False),
        ("https://forms.gle/abc?ref=mehamakor.co.il", False),
        ("", False),
        (None, False),
        # MEH-4147: a malformed URL (an admin PUT is not validated) is not a
        # Mehamakor link; it must not raise, now that the chat reads it.
        ("https://[bad", False),
    ],
)
def test_is_mehamakor_link_reads_the_host(value, expected):
    assert is_mehamakor_link(value) is expected


@pytest.mark.parametrize("field", ["website", "external_order_form"])
def test_owner_put_new_self_link_is_422_hebrew(client, db, field):
    user, producer = _owner(db)
    resp = client.put(
        "/producers/me", json={field: SELF_LINK}, headers=auth_header(user)
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "own_page_link"
    assert "במהמקור" in resp.json()["detail"]["message"]
    db.refresh(producer)
    assert getattr(producer, field) is None


def test_owner_put_external_link_saves(client, db):
    user, producer = _owner(db)
    resp = client.put(
        "/producers/me",
        json={"website": "https://ariel-power.co.il"},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.website == "https://ariel-power.co.il"


def test_owner_put_unchanged_stored_self_link_still_saves(client, db):
    """A business that stored its own page before the guard can still save the card."""
    user, producer = _owner(db, website=SELF_LINK)
    resp = client.put(
        "/producers/me",
        json={"website": SELF_LINK, "instagram": "ariel_power"},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.instagram == "ariel_power"


def test_owner_put_stored_self_link_with_padding_still_saves(client, db):
    """A stored value with stray spaces is the same value, not a new one."""
    user, _ = _owner(db, website=f"  {SELF_LINK} ")
    resp = client.put(
        "/producers/me", json={"website": SELF_LINK}, headers=auth_header(user)
    )
    assert resp.status_code == 200, resp.text


def test_admin_put_self_link_is_not_blocked(client, db):
    _, producer = _owner(db)
    admin = make_user(db, role="admin", email="admin-3999@example.com")
    resp = client.put(
        f"/admin/producers/{producer.id}",
        json={"website": SELF_LINK},
        headers=auth_header(admin),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.website == SELF_LINK
