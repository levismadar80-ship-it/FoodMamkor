"""MEH-4026 — the admin mints a business's «request a review» link.

The link is the owner's own (GET /producers/me/review-link, MEH-1428): same
builder (services/review_invite.py), same 30-day token. Each guard has its own
test, named for the input it covers.
"""

from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

from conftest import auth_header, make_producer, make_user
from app.auth import decode_review_invite_token


def _link(pid):
    return f"/admin/producers/{pid}/review-link"


def _token(url):
    return parse_qs(urlparse(url).query)["rt"][0]


def test_admin_gets_a_link_whose_token_is_bound_to_that_business(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="approved")
    r = client.post(_link(p.id), headers=auth_header(admin))
    assert r.status_code == 200, r.text
    body = r.json()
    claims = decode_review_invite_token(_token(body["url"]))
    assert claims is not None
    assert claims["producer_id"] == str(p.id)


def test_link_uses_the_slug_page_when_the_business_has_one(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="approved")
    p.slug = "irit-avivi"
    db.commit()
    r = client.post(_link(p.id), headers=auth_header(admin))
    assert urlparse(r.json()["url"]).path == "/p/irit-avivi"


def test_link_uses_the_id_page_when_the_business_has_no_slug(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="approved")
    p.slug = None
    db.commit()
    r = client.post(_link(p.id), headers=auth_header(admin))
    assert urlparse(r.json()["url"]).path == f"/producer/{p.id}"


def test_expires_at_is_thirty_days_out(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="approved")
    r = client.post(_link(p.id), headers=auth_header(admin))
    raw = r.json()["expires_at"]
    # Rule-5a reviewer: a naive timestamp is read as local time in the browser.
    assert raw.endswith("Z") or raw.endswith("+00:00"), raw
    expires = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    delta = expires - datetime.now(timezone.utc)
    assert timedelta(days=29, hours=23) < delta <= timedelta(days=30)


def test_pending_business_gets_409(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="pending")
    r = client.post(_link(p.id), headers=auth_header(admin))
    assert r.status_code == 409
    assert "rt=" not in r.text


def test_rejected_business_gets_409(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="rejected")
    r = client.post(_link(p.id), headers=auth_header(admin))
    assert r.status_code == 409


def test_draft_business_gets_409(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    r = client.post(_link(p.id), headers=auth_header(admin))
    assert r.status_code == 409


def test_unknown_business_gets_404(client, db):
    admin = make_user(db, role="admin")
    r = client.post(
        _link("00000000-0000-0000-0000-000000000000"), headers=auth_header(admin)
    )
    assert r.status_code == 404


def test_the_business_owner_gets_403(client, db):
    p = make_producer(db, status="approved")
    owner = make_user(db, role="producer")
    owner.producer_id = p.id
    db.commit()
    r = client.post(_link(p.id), headers=auth_header(owner))
    assert r.status_code == 403
    assert "rt=" not in r.text


def test_consumer_gets_403(client, db):
    p = make_producer(db, status="approved")
    consumer = make_user(db, role="consumer")
    r = client.post(_link(p.id), headers=auth_header(consumer))
    assert r.status_code == 403


def test_anonymous_gets_401(client, db):
    p = make_producer(db, status="approved")
    r = client.post(_link(p.id))
    assert r.status_code == 401
