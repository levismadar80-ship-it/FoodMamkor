"""
Module:   test_meh4132_credential_probes
Purpose:  GET /health/whatsapp and GET /health/email ask Meta and Resend
          whether the product's keys still work, and turn the answer into
          200 ok / 200 disabled (not production) / 503 error with a code.
          Never the key, never a message sent, never an exception.
Related:  backend/app/services/credential_probes.py, backend/app/routers/health.py
History:  MEH-4132 (creation, 01/12/2026: the staging WhatsApp token expired
          and nothing noticed it).
"""

from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.services import credential_probes as cp

TOKEN = "example-token-changeme"


@pytest.fixture(autouse=True)
def _fresh_probe_state():
    cp._cache.clear()
    cp._last_report_at.clear()
    yield
    cp._cache.clear()
    cp._last_report_at.clear()


@pytest.fixture
def wa_configured(monkeypatch):
    monkeypatch.setattr(cp.settings, "whatsapp_phone_number_id", "123456")
    monkeypatch.setattr(cp.settings, "whatsapp_access_token", TOKEN)


@pytest.fixture
def email_configured(monkeypatch):
    monkeypatch.setattr(cp.settings, "resend_api_key", TOKEN)


def _resp(status: int, body, url: str = "https://example.test") -> httpx.Response:
    return httpx.Response(status, json=body, request=httpx.Request("GET", url))


# ── WhatsApp ────────────────────────────────────────────────────────────────


def test_whatsapp_ok_reads_the_phone_number_object(client: TestClient, wa_configured):
    with patch.object(
        cp.httpx, "get", return_value=_resp(200, {"id": "123456"})
    ) as get:
        r = client.get("/health/whatsapp")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}
    # A read of our own phone-number object: never /messages, so nothing is sent.
    url = get.call_args.args[0]
    assert url.endswith("/123456")
    assert "/messages" not in url
    assert get.call_args.kwargs["headers"]["Authorization"] == f"Bearer {TOKEN}"


def test_whatsapp_expired_token_is_token_invalid(client: TestClient, wa_configured):
    body = {"error": {"message": "Error validating access token", "code": 190}}
    with patch.object(cp.httpx, "get", return_value=_resp(401, body)):
        r = client.get("/health/whatsapp")
    assert r.status_code == 503
    assert r.json() == {"status": "error", "http": 401, "code": "token_invalid"}
    assert TOKEN not in r.text


def test_whatsapp_other_graph_error_names_its_code(client: TestClient, wa_configured):
    body = {"error": {"message": "Unsupported get request", "code": 100}}
    with patch.object(cp.httpx, "get", return_value=_resp(400, body)):
        r = client.get("/health/whatsapp")
    assert r.status_code == 503
    assert r.json()["code"] == "graph_100"


def test_whatsapp_error_inside_a_200_is_an_error(client: TestClient, wa_configured):
    # AUD-009/010: Graph can carry an error object inside a 200.
    with patch.object(
        cp.httpx, "get", return_value=_resp(200, {"error": {"code": 190}})
    ):
        r = client.get("/health/whatsapp")
    assert r.status_code == 503
    assert r.json()["code"] == "token_invalid"


def test_whatsapp_no_answer_names_the_exception(client: TestClient, wa_configured):
    with patch.object(cp.httpx, "get", side_effect=httpx.ConnectTimeout("slow")):
        r = client.get("/health/whatsapp")
    assert r.status_code == 503
    assert r.json() == {"status": "error", "http": None, "code": "ConnectTimeout"}


def test_whatsapp_missing_config_is_an_outage_on_production(
    client: TestClient, monkeypatch
):
    monkeypatch.setattr(cp.settings, "whatsapp_access_token", "")
    monkeypatch.setattr(cp, "is_production", lambda: True)
    with patch.object(cp.httpx, "get") as get:
        r = client.get("/health/whatsapp")
        get.assert_not_called()
    assert r.status_code == 503
    assert r.json() == {"status": "error", "code": "missing_config"}


def test_whatsapp_missing_config_is_disabled_elsewhere(client: TestClient, monkeypatch):
    monkeypatch.setattr(cp.settings, "whatsapp_access_token", "")
    monkeypatch.setattr(cp, "is_production", lambda: False)
    r = client.get("/health/whatsapp")
    assert r.status_code == 200
    assert r.json() == {"status": "disabled"}


def test_whatsapp_answer_is_cached_so_a_burst_asks_meta_once(
    client: TestClient, wa_configured
):
    with patch.object(
        cp.httpx, "get", return_value=_resp(200, {"id": "123456"})
    ) as get:
        for _ in range(3):
            assert client.get("/health/whatsapp").status_code == 200
    assert get.call_count == 1


def test_route_failure_is_reported_once_per_code(client: TestClient, wa_configured):
    # Through the route, not cp.report directly: deleting the report() call in
    # health.py must turn this red.
    body = {"error": {"code": 190}}
    with (
        patch.object(cp.httpx, "get", return_value=_resp(401, body)),
        patch("sentry_sdk.capture_message") as capture,
    ):
        assert client.get("/health/whatsapp").status_code == 503
        assert client.get("/health/whatsapp").status_code == 503
    assert capture.call_count == 1
    assert "token_invalid" in capture.call_args.args[0]
    assert TOKEN not in capture.call_args.args[0]


def test_route_ok_is_not_reported(client: TestClient, wa_configured):
    with (
        patch.object(cp.httpx, "get", return_value=_resp(200, {"id": "123456"})),
        patch("sentry_sdk.capture_message") as capture,
    ):
        assert client.get("/health/whatsapp").status_code == 200
    capture.assert_not_called()


def _answered_by(version: str) -> httpx.Response:
    return httpx.Response(
        200,
        json={"id": "123456"},
        headers={"facebook-api-version": version},
        request=httpx.Request("GET", "https://example.test"),
    )


def test_whatsapp_answered_by_another_version_is_ok_and_reported(
    client: TestClient, wa_configured, monkeypatch
):
    # Meta answers a retired version with a newer one and no error at all.
    monkeypatch.setattr(cp.settings, "whatsapp_api_version", "v21.0")
    with (
        patch.object(cp.httpx, "get", return_value=_answered_by("v22.0")),
        patch("sentry_sdk.capture_message") as capture,
    ):
        r = client.get("/health/whatsapp")
    assert r.status_code == 200
    assert r.json() == {
        "status": "ok",
        "code": "version_moved",
        "asked": "v21.0",
        "served": "v22.0",
    }
    assert capture.call_count == 1
    assert "v22.0" in capture.call_args.args[0]


def test_whatsapp_answered_by_our_version_is_not_reported(
    client: TestClient, wa_configured, monkeypatch
):
    monkeypatch.setattr(cp.settings, "whatsapp_api_version", "v26.0")
    with (
        patch.object(cp.httpx, "get", return_value=_answered_by("v26.0")),
        patch("sentry_sdk.capture_message") as capture,
    ):
        r = client.get("/health/whatsapp")
    assert r.json() == {"status": "ok"}
    capture.assert_not_called()


def test_whatsapp_200_that_is_not_graph_is_an_error(client: TestClient, wa_configured):
    # A captive page or proxy answering 200 HTML is not a working token.
    html = httpx.Response(
        200, text="<html>hi</html>", request=httpx.Request("GET", "https://x.test")
    )
    with patch.object(cp.httpx, "get", return_value=html):
        r = client.get("/health/whatsapp")
    assert r.status_code == 503
    assert r.json() == {"status": "error", "http": 200, "code": "graph_unknown"}


def test_whatsapp_missing_phone_id_alone_is_missing_config(
    client: TestClient, monkeypatch
):
    monkeypatch.setattr(cp.settings, "whatsapp_phone_number_id", "")
    monkeypatch.setattr(cp.settings, "whatsapp_access_token", TOKEN)
    monkeypatch.setattr(cp, "is_production", lambda: True)
    with patch.object(cp.httpx, "get") as get:
        r = client.get("/health/whatsapp")
        get.assert_not_called()
    assert r.status_code == 503
    assert r.json()["code"] == "missing_config"


# ── Email (Resend) ──────────────────────────────────────────────────────────


def test_email_ok(client: TestClient, email_configured):
    with patch.object(cp.httpx, "get", return_value=_resp(200, {"data": []})) as get:
        r = client.get("/health/email")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}
    assert get.call_args.args[0] == cp.RESEND_DOMAINS_URL


def test_email_sending_only_key_still_counts_as_ok(
    client: TestClient, email_configured
):
    body = {"name": "restricted_api_key", "message": "This API key is restricted"}
    with patch.object(cp.httpx, "get", return_value=_resp(401, body)):
        r = client.get("/health/email")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_email_revoked_key_is_token_invalid(client: TestClient, email_configured):
    body = {"name": "validation_error", "message": "API key is invalid"}
    with patch.object(cp.httpx, "get", return_value=_resp(401, body)):
        r = client.get("/health/email")
    assert r.status_code == 503
    assert r.json() == {"status": "error", "http": 401, "code": "token_invalid"}
    assert TOKEN not in r.text


def test_email_server_error_names_the_status(client: TestClient, email_configured):
    with patch.object(cp.httpx, "get", return_value=_resp(500, {})):
        r = client.get("/health/email")
    assert r.status_code == 503
    assert r.json()["code"] == "http_500"


def test_email_missing_config_is_an_outage_on_production(
    client: TestClient, monkeypatch
):
    monkeypatch.setattr(cp.settings, "resend_api_key", "")
    monkeypatch.setattr(cp, "is_production", lambda: True)
    r = client.get("/health/email")
    assert r.status_code == 503
    assert r.json()["code"] == "missing_config"


def test_email_missing_config_is_disabled_elsewhere(client: TestClient, monkeypatch):
    monkeypatch.setattr(cp.settings, "resend_api_key", "")
    monkeypatch.setattr(cp, "is_production", lambda: False)
    r = client.get("/health/email")
    assert r.status_code == 200
    assert r.json() == {"status": "disabled"}


def test_email_no_answer_names_the_exception(client: TestClient, email_configured):
    with patch.object(cp.httpx, "get", side_effect=httpx.ConnectError("down")):
        r = client.get("/health/email")
    assert r.status_code == 503
    assert r.json() == {"status": "error", "http": None, "code": "ConnectError"}


def test_email_200_that_is_not_json_is_an_error(client: TestClient, email_configured):
    html = httpx.Response(
        200, text="<html>hi</html>", request=httpx.Request("GET", "https://x.test")
    )
    with patch.object(cp.httpx, "get", return_value=html):
        r = client.get("/health/email")
    assert r.status_code == 503
    assert r.json()["code"] == "not_json"


def test_email_rate_limit_is_not_a_red(client: TestClient, email_configured):
    # A 429 says nothing about the key; it must not open an uptime issue.
    body = {"name": "rate_limit_exceeded", "message": "Too many requests"}
    with patch.object(cp.httpx, "get", return_value=_resp(429, body)):
        r = client.get("/health/email")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "code": "rate_limited"}
    assert '"status":"ok"' in r.text  # the string the uptime cron greps
