"""MEH-4552: a route marked with `deprecated_route` answers with Deprecation,
Sunset and a successor Link; an unmarked route answers with none of them."""

from __future__ import annotations

from datetime import date

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.deprecation import MIN_NOTICE, deprecated_route


def _client() -> TestClient:
    app = FastAPI()

    @app.get(
        "/old",
        deprecated=True,
        dependencies=[Depends(deprecated_route(since=date(2027, 1, 1), sunset=date(2027, 4, 1), successor="/new"))],
    )
    def old() -> dict:
        return {"ok": True}

    @app.get("/new")
    def new() -> dict:
        return {"ok": True}

    return TestClient(app)


def test_marked_route_sends_deprecation_sunset_and_successor():
    res = _client().get("/old")
    assert res.status_code == 200
    assert res.json() == {"ok": True}
    # 2027-01-01T00:00:00Z in Unix seconds, RFC 9745 form.
    assert res.headers["Deprecation"] == "@1798761600"
    assert res.headers["Sunset"] == "Thu, 01 Apr 2027 00:00:00 GMT"
    assert res.headers["Link"] == '</new>; rel="successor-version"'


def test_unmarked_route_sends_none_of_them():
    res = _client().get("/new")
    assert res.status_code == 200
    for header in ("Deprecation", "Sunset", "Link"):
        assert header not in res.headers


def test_openapi_marks_only_the_old_route_deprecated():
    paths = _client().get("/openapi.json").json()["paths"]
    assert paths["/old"]["get"].get("deprecated") is True
    assert "deprecated" not in paths["/new"]["get"]


def test_no_successor_means_no_link():
    app = FastAPI()

    @app.get("/gone", dependencies=[Depends(deprecated_route(since=date(2027, 1, 1), sunset=date(2027, 6, 1)))])
    def gone() -> dict:
        return {}

    res = TestClient(app).get("/gone")
    assert res.headers["Sunset"] == "Tue, 01 Jun 2027 00:00:00 GMT"
    assert "Link" not in res.headers


def test_notice_shorter_than_the_policy_is_refused():
    with pytest.raises(ValueError, match="90 days"):
        deprecated_route(since=date(2027, 1, 1), sunset=date(2027, 1, 1) + MIN_NOTICE - date.resolution)
    # Exactly the minimum is allowed.
    deprecated_route(since=date(2027, 1, 1), sunset=date(2027, 1, 1) + MIN_NOTICE)
