"""
Module:   test_meh1943_error_incident_ref
Purpose:  MEH-1943 stage 3 (Stripe's request id): an unhandled exception's 500
          carries the same `X-Request-ID` the request was logged and tagged in
          Sentry under, so the site can show a short incident reference that
          leads straight to the event.
Touches:  Nothing outside the process: TestClient against a fresh FastAPI app
          built with the real `install_middlewares`.
Related:  backend/app/middleware.py::server_error_with_headers ·
          frontend/lib/errors.js `errorRef`.
History:  MEH-1943 (creation, 17/12).

WHAT DISCRIMINATES
------------------
ServerErrorMiddleware builds the 500 outside CorrelationIdMiddleware, so before
this change the header was absent on exactly the responses that need it
(asgi-correlation-id README, «Exception handling»). A sent id must come back
unchanged; with none sent, a fresh one is still returned.
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.middleware import install_middlewares


def _app() -> FastAPI:
    app = FastAPI()
    install_middlewares(app)

    @app.get("/meh1943/boom")
    def boom():
        raise RuntimeError("deliberate")

    return app


_CLIENT = TestClient(_app(), raise_server_exceptions=False)


def test_500_echoes_the_request_id_it_was_logged_under():
    rid = "0f1e2d3c4b5a69788796a5b4c3d2e1f0"
    r = _CLIENT.get("/meh1943/boom", headers={"X-Request-ID": rid})
    assert r.status_code == 500
    assert r.headers.get("x-request-id") == rid


def test_500_without_an_incoming_id_still_returns_one():
    r = _CLIENT.get("/meh1943/boom")
    assert r.status_code == 500
    assert len(r.headers.get("x-request-id") or "") >= 8


def test_500_never_echoes_an_invalid_incoming_id():
    """A forged header is replaced by a fresh id, not echoed."""
    resp = _CLIENT.get("/meh1943/boom", headers={"X-Request-ID": "not-a-uuid"})
    assert resp.status_code == 500
    rid = resp.headers.get("X-Request-ID")
    assert rid and rid != "not-a-uuid"
    assert all(c in "0123456789abcdef" for c in rid.replace("-", ""))
