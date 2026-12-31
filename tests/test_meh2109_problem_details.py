"""MEH-2109: an agent that sends `Accept: application/problem+json` gets every
4xx as an RFC 9457 problem document; every other client keeps FastAPI's
`{"detail": ...}` answer byte for byte."""

import json

import pytest
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.problem_details import PROBLEM_JSON, as_problem, problem_body

ASK = {"Accept": PROBLEM_JSON}


def test_404_is_a_problem_document_when_asked(client):
    reply = client.get("/producers/00000000-0000-4000-8000-000000000000", headers=ASK)
    assert reply.status_code == 404
    assert reply.headers["content-type"] == PROBLEM_JSON
    body = reply.json()
    assert body["type"] == "about:blank"
    assert body["status"] == 404
    assert body["title"] == "Not Found"
    assert isinstance(body["detail"], str) and body["detail"]


def test_404_is_unchanged_without_the_accept_header(client):
    reply = client.get("/producers/00000000-0000-4000-8000-000000000000")
    assert reply.status_code == 404
    assert reply.headers["content-type"] == "application/json"
    assert set(reply.json()) == {"detail"}


def test_422_carries_the_validation_errors(client):
    reply = client.get("/producers?limit=not-a-number", headers=ASK)
    assert reply.status_code == 422
    assert reply.headers["content-type"] == PROBLEM_JSON
    body = reply.json()
    assert body["status"] == 422
    assert body["title"] in {"Unprocessable Content", "Unprocessable Entity"}
    assert isinstance(body["detail"], str)
    assert body["errors"] and body["errors"][0]["loc"][-1] == "limit"


def test_422_unchanged_without_the_accept_header(client):
    reply = client.get("/producers?limit=not-a-number")
    assert reply.status_code == 422
    assert isinstance(reply.json()["detail"], list)


def test_api_error_dict_keeps_code_and_hebrew_message():
    body = problem_body(422, {"code": "bad_cursor", "message": "הסמן לא תקין", "params": {"a": 1}})
    assert body["detail"] == "הסמן לא תקין"
    assert body["code"] == "bad_cursor"
    assert body["params"] == {"a": 1}


def _request(accept: str) -> Request:
    return Request({"type": "http", "method": "GET", "path": "/", "headers": [(b"accept", accept.encode())]})


def test_slowapi_429_error_key_becomes_detail_and_headers_survive():
    original = JSONResponse({"error": "Rate limit exceeded: 60 per 1 minute"}, status_code=429,
                            headers={"Retry-After": "60"})
    reply = as_problem(_request(PROBLEM_JSON), original)
    body = json.loads(bytes(reply.body))
    assert reply.status_code == 429
    assert reply.headers["retry-after"] == "60"
    assert reply.media_type == PROBLEM_JSON
    assert body["detail"].startswith("Rate limit exceeded")
    assert body["title"] == "Too Many Requests"


def test_success_is_never_rewritten():
    ok = JSONResponse({"detail": "fine"}, status_code=200)
    assert as_problem(_request(PROBLEM_JSON), ok) is ok


def test_unknown_route_is_byte_identical_without_the_header(client):
    for headers in ({}, {"Accept": "application/json"}, {"Accept": "*/*"},
                    {"Accept": f"{PROBLEM_JSON};q=0"}):
        reply = client.get("/no-such-route-meh2109", headers=headers)
        assert reply.status_code == 404
        assert reply.content == b'{"detail":"Not Found"}', headers
        assert "accept" not in reply.headers.get("vary", "").lower(), headers


def test_problem_answer_varies_on_accept(client):
    reply = client.get("/no-such-route-meh2109", headers=ASK)
    assert reply.json() == {"type": "about:blank", "title": "Not Found", "status": 404, "detail": "Not Found"}
    assert "accept" in reply.headers["vary"].lower()


def test_real_api_error_route_keeps_code_and_hebrew_detail(client):
    from app.services.holiday_campaigns import ONE_CLICK_PATH

    reply = client.post(f"{ONE_CLICK_PATH}?token=not-a-valid-token", headers=ASK)
    assert reply.status_code == 400
    body = reply.json()
    assert body["code"] == "unsubscribe_link_invalid"
    assert body["detail"] == "הקישור אינו תקין או שפג תוקפו."
    assert body["title"] == "Bad Request"


def test_405_keeps_allow_header(client):
    reply = client.delete("/openapi-public.json", headers=ASK)
    assert reply.status_code == 405
    assert "allow" in reply.headers
    assert reply.json()["status"] == 405


def test_rate_limited_route_answers_a_problem_with_limit_headers():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from slowapi import Limiter
    from slowapi.errors import RateLimitExceeded
    from slowapi.util import get_remote_address

    from app import problem_details

    limiter = Limiter(key_func=get_remote_address, headers_enabled=True)
    mini = FastAPI()
    mini.state.limiter = limiter
    mini.add_exception_handler(RateLimitExceeded, problem_details.rate_limited)

    @mini.get("/once")
    @limiter.limit("1/minute")
    def once(request: Request) -> JSONResponse:
        return JSONResponse({"ok": "yes"})

    c = TestClient(mini)
    assert c.get("/once").status_code == 200
    plain = c.get("/once")
    assert plain.status_code == 429
    # MEH-4467: `error` alone reached no form; every one of them reads `detail`.
    assert plain.json()["error"].startswith("Rate limit exceeded")
    assert plain.json()["detail"]["code"] == "rate_limited"
    assert "retry-after" in plain.headers
    asked = c.get("/once", headers=ASK)
    assert asked.status_code == 429
    assert asked.headers["content-type"] == PROBLEM_JSON
    assert asked.json()["title"] == "Too Many Requests"
    assert asked.json()["detail"].startswith("Rate limit exceeded")
    assert "retry-after" in asked.headers
    assert "x-ratelimit-limit" in asked.headers


@pytest.mark.parametrize(
    ("left", "code"),
    [
        (30, "rate_limited"),  # a daily limit about to open is not «tomorrow»
        (10 * 60, "rate_limited"),
        (14 * 60, "rate_limited_hour"),  # 14 minutes is more than «a few»
        (60 * 60, "rate_limited_hour"),
        (3 * 60 * 60, "rate_limited_day"),
        (None, "rate_limited_day"),  # the counter can't be read: the whole window
    ],
)
def test_a_refusal_names_the_wait_that_is_left(monkeypatch, left, code):
    """MEH-4467: a real 429 of a daily limit, with `left` seconds to go."""
    import time

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from slowapi import Limiter
    from slowapi.errors import RateLimitExceeded
    from slowapi.util import get_remote_address

    from app import problem_details

    limiter = Limiter(key_func=get_remote_address)
    mini = FastAPI()
    mini.state.limiter = limiter
    mini.add_exception_handler(RateLimitExceeded, problem_details.rate_limited)

    @mini.get("/once")
    @limiter.limit("1/day")
    def once(request: Request) -> JSONResponse:
        return JSONResponse({"ok": "yes"})

    def stats(*_args):
        if left is None:
            raise RuntimeError("no counter")
        return time.time() + left, 0

    c = TestClient(mini)
    assert c.get("/once").status_code == 200
    monkeypatch.setattr(limiter.limiter, "get_window_stats", stats)
    refused = c.get("/once")
    assert refused.status_code == 429
    assert refused.json()["detail"]["code"] == code
