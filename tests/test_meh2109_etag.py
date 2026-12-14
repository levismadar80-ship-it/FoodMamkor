"""MEH-2109: ETag and 304 Not Modified on anonymous GET reads (app/etag.py).

Behaviour: real requests through the whole app, plus one direct run of the
middleware for the message shape GZip depends on.
"""

import asyncio

import pytest

from app import etag
from app.etag import ETagMiddleware, _matches
from tests.conftest import make_producer


def test_a_catalog_read_carries_an_etag_and_a_repeat_gets_304(client, db):
    make_producer(db, name="מאפיית בדיקה")
    db.commit()
    first = client.get("/producers")
    assert first.status_code == 200
    tag = first.headers["etag"]
    assert tag.startswith('W/"')

    again = client.get("/producers", headers={"If-None-Match": tag})
    assert again.status_code == 304
    assert again.content == b""
    assert again.headers["etag"] == tag
    # The cache policy travels with the 304, so the edge keeps obeying it.
    assert again.headers["cache-control"] == first.headers["cache-control"]


def test_a_changed_catalog_gets_a_new_tag_and_a_full_answer(client, db):
    make_producer(db, name="משק ראשון")
    db.commit()
    tag = client.get("/producers").headers["etag"]
    make_producer(db, name="משק שני")
    db.commit()
    after = client.get("/producers", headers={"If-None-Match": tag})
    assert after.status_code == 200
    assert after.headers["etag"] != tag
    assert len(after.json()) == 2


def test_the_tag_does_not_depend_on_compression(client, db):
    for i in range(25):
        make_producer(db, name=f"בית עסק לבדיקת דחיסה מספר {i} עם שם ארוך")
    db.commit()
    zipped = client.get("/producers", headers={"Accept-Encoding": "gzip"})
    plain = client.get("/producers", headers={"Accept-Encoding": "identity"})
    assert zipped.headers.get("content-encoding") == "gzip"
    assert plain.headers.get("content-encoding") is None
    assert zipped.headers["etag"] == plain.headers["etag"]


def test_a_signed_in_read_and_a_write_get_no_tag(client):
    signed = client.get("/categories", headers={"Authorization": "Bearer x"})
    assert "etag" not in signed.headers
    posted = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "ping"})
    assert "etag" not in posted.headers


def test_an_error_gets_no_tag(client):
    resp = client.get("/producers/by-slug/no-such-business-anywhere")
    assert resp.status_code == 404
    assert "etag" not in resp.headers


def test_weak_comparison_and_lists():
    assert _matches('W/"abc"', 'W/"abc"')
    assert _matches('"abc"', 'W/"abc"')
    assert _matches('"x", W/"abc"', 'W/"abc"')
    assert _matches("*", 'W/"abc"')
    assert not _matches('W/"abd"', 'W/"abc"')


def test_etag_layer_hands_gzip_one_body_message():
    """GZip's 1 KB floor applies only when it sees the whole body in one
    message (tests/test_public_cache_and_gzip.py). A handler that streams in
    two chunks must still reach GZip as one."""

    async def handler(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ab", "more_body": True})
        await send({"type": "http.response.body", "body": b"cd", "more_body": False})

    sent = []

    async def send(message):
        sent.append(message)

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    scope = {"type": "http", "method": "GET", "headers": []}
    asyncio.run(ETagMiddleware(handler)(scope, receive, send))
    bodies = [m for m in sent if m["type"] == "http.response.body"]
    assert len(bodies) == 1
    assert bodies[0]["body"] == b"abcd"
    assert bodies[0]["more_body"] is False


def _run(handler, request_headers=()):
    sent = []

    async def send(message):
        sent.append(message)

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    scope = {"type": "http", "method": "GET", "headers": list(request_headers)}
    asyncio.run(ETagMiddleware(handler)(scope, receive, send))
    return sent


def _answer(headers, chunks=(b"same for everyone",)):
    async def handler(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": headers})
        for i, chunk in enumerate(chunks):
            last = i == len(chunks) - 1
            await send(
                {"type": "http.response.body", "body": chunk, "more_body": not last}
            )

    return handler


def _start(sent):
    return dict(sent[0]["headers"]) if sent[0]["type"] == "http.response.start" else {}


@pytest.mark.parametrize(
    "header",
    [
        (b"set-cookie", b"refresh_token=x; HttpOnly"),
        (b"cache-control", b"no-store"),
        (b"cache-control", b"private, max-age=0"),
    ],
    ids=["set-cookie", "no-store", "private"],
)
def test_a_per_person_answer_gets_no_tag(header):
    sent = _run(_answer([header]))
    assert b"etag" not in _start(sent)


def test_a_304_keeps_vary_and_cache_control():
    headers = [(b"cache-control", b"public, s-maxage=30"), (b"vary", b"Accept")]
    tag = _start(_run(_answer(headers)))[b"etag"]
    sent = _run(_answer(headers), [(b"if-none-match", tag)])
    start = _start(sent)
    assert sent[0]["status"] == 304
    assert start[b"vary"] == b"Accept"
    assert start[b"cache-control"] == b"public, s-maxage=30"
    assert b"content-length" not in start


def test_a_body_past_the_buffer_streams_through_untagged(monkeypatch):
    monkeypatch.setattr(etag, "MAX_BUFFERED", 4)
    sent = _run(_answer([], chunks=(b"abc", b"def", b"ghi")))
    starts = [m for m in sent if m["type"] == "http.response.start"]
    assert len(starts) == 1
    assert b"etag" not in dict(starts[0]["headers"])
    body = b"".join(m["body"] for m in sent if m["type"] == "http.response.body")
    assert body == b"abcdefghi"
    assert sent[-1]["more_body"] is False
