"""MEH-4783 — sharing one's saved businesses with a link.

The link is live and view-only: whoever holds it sees the approved businesses
its owner has saved right now, and nothing about the owner. Stopping the share
kills the link for good; sharing again makes another one.
"""

from __future__ import annotations

import json
import secrets
import uuid

import pytest

from app.models.favorite_share import FavoriteShareLink
from app.models.models import User
from app.utils.pii import redact_url_tokens
from tests.conftest import auth_header, make_producer, make_user

ME = "/users/me/favorites-share"


@pytest.fixture(autouse=True)
def _no_rate_limit(monkeypatch):
    from app.rate_limit import limiter

    monkeypatch.setattr(limiter, "enabled", False)


def _save(client, user, producer):
    r = client.post(f"/users/me/favorites/{producer.id}", headers=auth_header(user))
    assert r.status_code == 201, r.text


def _share(client, user) -> str:
    r = client.post(ME, headers=auth_header(user))
    assert r.status_code == 200, r.text
    return r.json()["token"]


def _names(client, token):
    r = client.get(f"/shared-favorites/{token}")
    assert r.status_code == 200, r.text
    return [p["name"] for p in r.json()["businesses"]]


def test_no_link_until_the_owner_makes_one(client, db):
    user = make_user(db)
    r = client.get(ME, headers=auth_header(user))
    assert r.status_code == 200
    assert r.json() == {"token": None}


def test_a_guest_with_the_link_sees_the_list_newest_first_and_it_stays_live(client, db):
    user = make_user(db)
    first = make_producer(db, name="מאפיית האלון")
    second = make_producer(db, name="משק הדבש")
    _save(client, user, first)
    token = _share(client, user)
    assert _names(client, token) == ["מאפיית האלון"]
    _save(client, user, second)
    assert _names(client, token) == ["משק הדבש", "מאפיית האלון"]
    client.delete(f"/users/me/favorites/{first.id}", headers=auth_header(user))
    assert _names(client, token) == ["משק הדבש"]


def test_a_list_that_emptied_is_an_empty_list_not_a_dead_link(client, db):
    assert _names(client, _share(client, make_user(db))) == []


def test_the_public_answer_says_nothing_about_the_owner(client, db):
    user = make_user(db, email="private-person@example.com")
    user.name = "שם פרטי מאוד"
    db.commit()
    _save(client, user, make_producer(db))
    r = client.get(f"/shared-favorites/{_share(client, user)}")
    body = json.dumps(r.json(), ensure_ascii=False)
    assert set(r.json()) == {"businesses"}
    for secret in (str(user.id), "private-person@example.com", "שם פרטי מאוד"):
        assert secret not in body
    assert "no-store" in r.headers["cache-control"]
    assert r.headers["x-robots-tag"] == "noindex"


def test_sharing_twice_keeps_the_link_already_sent(client, db):
    user = make_user(db)
    token = _share(client, user)
    assert _share(client, user) == token
    assert client.get(ME, headers=auth_header(user)).json() == {"token": token}


def test_a_stopped_link_is_dead_for_good(client, db):
    user = make_user(db)
    old = _share(client, user)
    assert client.delete(ME, headers=auth_header(user)).status_code == 204
    assert client.get(ME, headers=auth_header(user)).json() == {"token": None}
    assert client.get(f"/shared-favorites/{old}").status_code == 404
    new = _share(client, user)
    assert new != old
    assert client.get(f"/shared-favorites/{old}").status_code == 404
    assert client.get(f"/shared-favorites/{new}").status_code == 200


def test_stopping_twice_is_fine(client, db):
    assert client.delete(ME, headers=auth_header(make_user(db))).status_code == 204


def test_one_person_cannot_stop_another_ones_link(client, db):
    token = _share(client, make_user(db, email="a@example.com"))
    other = make_user(db, email="b@example.com")
    client.delete(ME, headers=auth_header(other))
    assert client.get(f"/shared-favorites/{token}").status_code == 200


def test_a_business_that_is_not_live_is_not_shown(client, db):
    user = make_user(db)
    producer = make_producer(db)
    _save(client, user, producer)
    token = _share(client, user)
    producer.status = "inactive"
    db.commit()
    assert _names(client, token) == []


def test_unknown_blocked_and_deleted_all_answer_like_a_stopped_link(client, db):
    user = make_user(db)
    token = _share(client, user)
    unknown = client.get(f"/shared-favorites/{'x' * 22}")
    assert unknown.status_code == 404
    # Not a link we made: the same answer, and never a query (NUL breaks one).
    for junk in ("x" * 500, "%00", "a%00" + "b" * 20, uuid.uuid4().hex):
        answer = client.get(f"/shared-favorites/{junk}")
        assert (answer.status_code, answer.json()) == (404, unknown.json())

    user.is_blocked = True
    db.commit()
    blocked = client.get(f"/shared-favorites/{token}")
    assert (blocked.status_code, blocked.json()) == (404, unknown.json())

    db.query(User).filter(User.id == user.id).delete()
    db.commit()
    assert db.query(FavoriteShareLink).count() == 0
    deleted = client.get(f"/shared-favorites/{token}")
    assert (deleted.status_code, deleted.json()) == (404, unknown.json())


@pytest.mark.parametrize(
    "url",
    [
        "/shared-favorites/{}",
        "/api/shared-favorites/{}?x=1",
        "https://mehamakor.co.il/favorites/shared/{}",
        "https://mehamakor.co.il/en/favorites/shared/{}",
        "/login?redirect=%2Ffavorites%2Fshared%2F{}",
    ],
)
def test_the_link_never_reaches_the_error_log(url):
    token = secrets.token_urlsafe(16)
    assert redact_url_tokens(url.format(token)) == url.format("[token]")


@pytest.mark.parametrize("method", ["get", "post", "delete"])
def test_a_guest_has_no_link_to_manage(client, method):
    assert getattr(client, method)(ME).status_code == 401
