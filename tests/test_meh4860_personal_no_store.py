"""
Module:   test_meh4860_personal_no_store
Purpose:  An answer that belongs to one person tells the browser and any cache
          on the way not to keep it (ASVS 5.0 14.3.2, 14.2.2). Before this,
          about 35 routes set the header by hand, and /auth/me, the admin
          routes and every new signed-in route sent no rule at all.
Touches:  The test database (users, one session).
Related:  backend/app/middleware.py::add_security_headers ·
          tests/test_public_cache_and_gzip.py (the public catalog keeps its
          own value) · tests/test_meh2109_etag.py.
History:  MEH-4860 (creation, 26/12/2026).
"""

from __future__ import annotations

import pytest

from app.routers.producers import _PUBLIC_CATALOG_CACHE
from tests.conftest import auth_header, make_user

NO_STORE = "private, no-store"
PASSWORD = "Zx7-example-Yp9"


@pytest.mark.parametrize(
    "path,role",
    [("/auth/me", "consumer"), ("/admin/producers", "admin")],
)
def test_a_signed_in_answer_is_not_stored(client, db, path, role):
    user = make_user(db, role=role)
    r = client.get(path, headers=auth_header(user))
    assert r.status_code == 200, r.text
    assert r.headers.get("cache-control") == NO_STORE


def test_a_refused_signed_in_answer_is_not_stored(client, db):
    """The 403 names what the caller may not see; it is theirs too."""
    user = make_user(db)
    r = client.get("/admin/producers", headers=auth_header(user))
    assert r.status_code == 403
    assert r.headers.get("cache-control") == NO_STORE


def test_the_sign_in_answer_is_not_stored(client, db):
    """No Authorization on this request: the answer itself opens the session
    (it carries the access token and two cookies)."""
    user = make_user(db, password=PASSWORD)
    r = client.post("/auth/login", json={"email": user.email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    assert "set-cookie" in r.headers
    assert r.headers.get("cache-control") == NO_STORE


@pytest.mark.parametrize("signed_in", [False, True])
def test_a_rule_the_route_set_is_kept(client, db, signed_in):
    headers = auth_header(make_user(db)) if signed_in else {}
    r = client.get("/producers", headers=headers)
    assert r.status_code == 200
    assert r.headers.get("cache-control") == _PUBLIC_CATALOG_CACHE


def test_control_an_anonymous_answer_gets_no_rule(client):
    """Without this, stamping every response would pass the tests above and
    switch off the ETag layer for crawlers."""
    r = client.get("/producers/count")
    assert r.status_code == 200
    assert "cache-control" not in r.headers
