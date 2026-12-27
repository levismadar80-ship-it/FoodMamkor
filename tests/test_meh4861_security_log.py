"""
Module:   test_meh4861_security_log
Purpose:  A sign-in, a failed one, a 403 and a 429 each leave one log line that
          says who and where without personal data, and a token in a link never
          reaches the access log (ASVS 5.0 16.2.5, 16.3.1, 16.3.2, 16.3.3).
Touches:  The test database (users); starts one uvicorn process on a free port.
Related:  backend/app/logging_config.py · tests/test_meh4467_no_pii_in_logs.py
          (the same promise over every logger call) ·
          tests/test_meh3273_sentry_transaction_scrub.py (the token list).
History:  MEH-4861 (creation, 26/12/2026).
"""

from __future__ import annotations

import json
import logging
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest
import structlog.testing

from fastapi import Request, Response

from app.middleware import _try_extract_user_id
from app.logging_config import log_refusal
from app.utils.pii import redact_url_tokens
from tests.conftest import auth_header, make_user

PASSWORD = "Zx7-example-Yp9"
BACKEND = Path(__file__).resolve().parents[1] / "backend"


def _lines(records, event):
    return [r for r in records if r["event"] == event]


@pytest.mark.parametrize(
    "extra", [{}, {"Authorization": "x"}, {"Authorization": "Bearer x"}]
)
def test_a_wrong_password_leaves_one_line_without_the_address(client, db, extra):
    user = make_user(db, password=PASSWORD)
    with structlog.testing.capture_logs() as records:
        r = client.post(
            "/auth/login",
            json={"email": user.email, "password": "not-the-one-1"},
            headers=extra,
        )
    assert r.status_code == 401
    [line] = _lines(records, "refused")
    assert (line["status"], line["method"], line["route"]) == (
        401,
        "POST",
        "/auth/login",
    )
    assert line["user_id"] == str(user.id)  # which account was tried
    assert line["request_id"] == r.headers["x-request-id"]
    assert user.email not in json.dumps(records, default=str)
    assert not _lines(records, "session_opened")


def test_a_wrong_address_names_no_account(client, db):
    with structlog.testing.capture_logs() as records:
        client.post(
            "/auth/login", json={"email": "none@example.com", "password": "x-1-y-2-z"}
        )
    [line] = _lines(records, "refused")
    assert line["user_id"] is None


def test_a_sign_in_leaves_one_line_and_a_refresh_none(client, db):
    user = make_user(db, password=PASSWORD)
    with structlog.testing.capture_logs() as records:
        r = client.post("/auth/login", json={"email": user.email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    [line] = _lines(records, "session_opened")
    assert (line["user_id"], line["role"]) == (str(user.id), "consumer")
    assert user.email not in json.dumps(records, default=str)
    assert not _lines(records, "refused")

    cookies = "; ".join(c.split(";")[0] for c in r.headers.get_list("set-cookie"))
    with structlog.testing.capture_logs() as records:
        r = client.post("/auth/refresh", headers={"Cookie": cookies})
    assert r.status_code == 200, r.text
    assert not _lines(records, "session_opened")


def test_a_customer_on_an_admin_route_is_named_by_id(client, db):
    user = make_user(db)
    target = "00000000-0000-4000-8000-000000000001"
    with structlog.testing.capture_logs() as records:
        r = client.post(f"/admin/producers/{target}/approve", headers=auth_header(user))
    assert r.status_code == 403, r.text
    [line] = _lines(records, "refused")
    assert (line["status"], line["user_id"]) == (403, str(user.id))
    assert target not in line["route"] and "{" in line["route"], line["route"]
    assert line["route"].startswith("/admin/producers/")


def test_a_signed_email_address_is_not_logged_as_an_account(client):
    """A newsletter link is signed with the same key, its `sub` an address."""
    from joserfc import jwt

    from app.auth import _jwt_key

    token = jwt.encode({"alg": "HS256"}, {"sub": "dana@example.com"}, _jwt_key())
    with structlog.testing.capture_logs() as records:
        log_refusal(
            Request({"type": "http", "method": "GET", "path": "/x", "headers": []}),
            Response(status_code=403),
            lambda _r: _try_extract_user_id(
                Request(
                    {
                        "type": "http",
                        "headers": [(b"authorization", f"Bearer {token}".encode())],
                    }
                )
            ),
        )
    [line] = _lines(records, "refused")
    assert line["user_id"] is None
    assert "dana" not in json.dumps(records, default=str)


@pytest.mark.parametrize(
    "call",
    [
        lambda c: c.get("/producers/count"),  # 200
        lambda c: c.get("/auth/me"),  # 401, a page opened signed out
        lambda c: c.post("/auth/refresh"),  # 401, an old tab
        lambda c: c.post(  # 401, an expired token
            "/auth/logout-all-devices", headers={"Authorization": "Bearer x"}
        ),
        lambda c: c.get("/no-such-page"),  # 404
    ],
)
def test_control_an_ordinary_answer_leaves_no_line(client, call):
    with structlog.testing.capture_logs() as records:
        call(client)
    assert not _lines(records, "refused")


def test_a_rate_limit_refusal_leaves_a_line(client, db):
    """The login ceiling per address (MEH-3372) answers 429 from the handler."""
    body = {"email": "nobody@example.com", "password": "not-the-one-1"}
    with structlog.testing.capture_logs() as records:
        codes = [client.post("/auth/login", json=body).status_code for _ in range(12)]
    assert 429 in codes, codes
    statuses = [r["status"] for r in _lines(records, "refused")]
    assert statuses == codes


# --- the access log ---------------------------------------------------------


def _token_routes() -> list[str]:
    """Every address in the app that carries a token, in its path or query."""
    from app.main import app

    spec = app.openapi()
    out = []
    for path, methods in spec["paths"].items():
        params = [p for m in methods.values() for p in m.get("parameters", [])]
        query = {p["name"] for p in params if p["in"] == "query"}
        if "{token}" in path:
            out.append(path)
        out += [f"{path}?{q}={{token}}" for q in sorted(query) if "token" in q]
    return out


# token_urlsafe(32), token_urlsafe(16), the short share code, a compact JWT.
SECRETS = [
    "A" * 20 + "_" + "b" * 22,
    "A" * 10 + "-" + "b" * 11,
    "Ab3" * 4,
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
]


def _shapes(address: str) -> list[str]:
    """The kinds of token this address really takes."""
    if "?" in address:
        return SECRETS
    if "/shared-favorites/" in address:
        return [SECRETS[1]]
    if "/producer-preview/" in address:
        return [SECRETS[2], SECRETS[3]]
    return [SECRETS[0]]


def test_every_token_address_is_masked_in_the_access_log():
    from app.logging_config import AccessLogTokenFilter

    addresses = [a.replace("{token}", s) for a in _token_routes() for s in _shapes(a)]
    # Two the schema does not show.
    addresses.append(f"/calendar/orders/{SECRETS[0]}.ics")
    addresses.append(
        f"/users/me/push?endpoint=https%3A%2F%2Fpush.example%2F{SECRETS[0]}"
    )
    addresses.append(f"/webhooks/whatsapp?hub.mode=x&hub.verify_token={SECRETS[1]}")
    assert len(addresses) > 10, addresses  # control: the scan found the routes
    leaks = []
    for address in addresses:
        record = logging.LogRecord(
            "uvicorn.access",
            logging.INFO,
            "",
            0,
            '%s - "%s %s HTTP/%s" %d',
            ("1.2.3.4:5", "GET", address, "1.1", 200),
            None,
        )
        assert AccessLogTokenFilter().filter(record) is True
        assert len(record.args) == 5
        if any(s in record.getMessage() for s in SECRETS):
            leaks.append(record.getMessage())
    assert not leaks, leaks


def test_a_name_typed_in_the_admin_search_is_masked():
    assert (
        redact_url_tokens("/admin/users?page=2&search=dana%40example.com&role=x")
        == "/admin/users?page=2&search=[search]&role=x"
    )


def test_a_real_server_prints_the_line_without_the_token(tmp_path):
    """uvicorn sets up its loggers by itself, so only a real process shows that
    the filter is still there when it prints."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    out = tmp_path / "server.log"
    with out.open("w") as f:
        server = subprocess.Popen(
            [
                sys.executable,
                "-u",
                "-m",
                "uvicorn",
                "app.main:app",
                "--port",
                str(port),
            ],
            cwd=BACKEND,
            stdout=f,
            stderr=subprocess.STDOUT,
        )
        try:
            url = (
                f"http://127.0.0.1:{port}/no-such/registrations/{SECRETS[0]}?token=abc"
            )
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline and server.poll() is None:
                try:
                    urllib.request.urlopen(url, timeout=5)
                except urllib.error.HTTPError:
                    break
                except OSError:
                    time.sleep(0.3)
        finally:
            server.terminate()
            server.wait(timeout=30)
    text = out.read_text()
    assert re.search(r'"GET \S*/registrations/\[token\]\?token=\[token\] HTTP', text), (
        text
    )
    assert SECRETS[0] not in text and "token=abc" not in text
