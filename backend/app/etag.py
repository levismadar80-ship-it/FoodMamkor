"""ETag and 304 Not Modified for anonymous GET reads (MEH-2109).

Purpose:  an agent or crawler that reads the same page of the catalog again
          sends `If-None-Match` with the ETag it got, and gets an empty 304
          when nothing changed, instead of the whole body again
          (RFC 9110 §8.8.3 and §13.1.2).
Does:     buffers a GET response with no `Authorization` header, hashes
          the body (before GZip, so the tag does not depend on the encoding)
          and adds a weak `ETag`. A matching `If-None-Match` turns the answer
          into a 304 with the same headers and no body.
Does NOT: tag a signed-in read (the bearer is per person), a response that
          sets a cookie or says no-store/private, a status other than 200,
          a response that already has an ETag, an event stream, or a body
          past `MAX_BUFFERED` (that one streams through untagged).
          It saves bytes on the wire, not work on the server: the handler
          still runs.
Related:  app/middleware.py install_middlewares (position: innermost, inside
          GZip; it hands GZip the whole body in one message, which keeps
          GZip's 1 KB floor working) · tests/test_meh2109_etag.py.
History:  MEH-2109 (agent readiness, Sapir 10/12/2026).
"""

from __future__ import annotations

import hashlib

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

# A catalog page is tens of KB; past this the body streams through untagged.
MAX_BUFFERED = 2 * 1024 * 1024

# Headers a 304 keeps (RFC 9110 §15.4.5); the body's own headers are dropped.
_DROPPED_ON_304 = (
    "content-length",
    "content-type",
    "content-encoding",
    "transfer-encoding",
)


def etag_for(body: bytes) -> str:
    return 'W/"' + hashlib.blake2b(body, digest_size=16).hexdigest() + '"'


def _matches(if_none_match: str, etag: str) -> bool:
    """Weak comparison (RFC 9110 §13.1.2): `*` or any listed tag, W/ ignored."""
    if if_none_match.strip() == "*":
        return True
    bare = etag.removeprefix("W/")
    return any(
        tag.strip().removeprefix("W/") == bare for tag in if_none_match.split(",")
    )


def _wants_tag(scope: Scope) -> bool:
    """An anonymous GET; a bearer read is per person. Not HEAD: Starlette
    sends HEAD an empty body, so its tag would differ from the GET's."""
    if scope["type"] != "http" or scope["method"] != "GET":
        return False
    return "authorization" not in Headers(scope=scope)


def _taggable(start: Message) -> bool:
    """A 200 that is the same for everyone: no Set-Cookie, not no-store or
    private (GET /auth/verify-email answers 200 with both and a one-time
    token), no tag of its own, not an event stream."""
    headers = Headers(raw=start["headers"])
    cache_control = headers.get("cache-control", "").lower()
    return (
        start["status"] == 200
        and "etag" not in headers
        and "set-cookie" not in headers
        and "no-store" not in cache_control
        and "private" not in cache_control
        and not headers.get("content-type", "").startswith("text/event-stream")
    )


class _Responder:
    """Holds one response until its last body chunk, then tags it."""

    def __init__(self, send: Send, request_headers: Headers) -> None:
        self.send = send
        self.request_headers = request_headers
        self.start: Message | None = None
        self.chunks: list[bytes] = []
        self.size = 0
        self.passing_through = False

    async def __call__(self, message: Message) -> None:
        if self.passing_through:
            await self.send(message)
        elif message["type"] == "http.response.start":
            await self._on_start(message)
        elif self.start is None:
            await self.send(message)
        elif message["type"] != "http.response.body":
            # Not a plain body (pathsend, trailers): send what is held,
            # untagged, and pass the rest through.
            await self._flush_untagged()
            await self.send(message)
        else:
            await self._on_body(message)

    async def _on_start(self, message: Message) -> None:
        if _taggable(message):
            self.start = message
        else:
            self.passing_through = True
            await self.send(message)

    async def _on_body(self, message: Message) -> None:
        body = message.get("body", b"")
        self.chunks.append(body)
        self.size += len(body)
        if not message.get("more_body", False):
            assert self.start is not None
            await self._finish(self.start, b"".join(self.chunks))
        elif self.size > MAX_BUFFERED:
            await self._flush_untagged()

    async def _flush_untagged(self) -> None:
        self.passing_through = True
        assert self.start is not None
        await self.send(self.start)
        body = b"".join(self.chunks)
        self.chunks.clear()
        await self.send({"type": "http.response.body", "body": body, "more_body": True})

    async def _finish(self, start: Message, body: bytes) -> None:
        etag = etag_for(body)
        headers = MutableHeaders(raw=list(start["headers"]))
        headers["ETag"] = etag
        if_none_match = self.request_headers.get("if-none-match")
        if if_none_match is not None and _matches(if_none_match, etag):
            for name in _DROPPED_ON_304:
                if name in headers:
                    del headers[name]
            await self.send(
                {"type": "http.response.start", "status": 304, "headers": headers.raw}
            )
            await self.send(
                {"type": "http.response.body", "body": b"", "more_body": False}
            )
            return
        await self.send({**start, "headers": headers.raw})
        await self.send(
            {"type": "http.response.body", "body": body, "more_body": False}
        )


class ETagMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if not _wants_tag(scope):
            await self.app(scope, receive, send)
            return
        await self.app(scope, receive, _Responder(send, Headers(scope=scope)))
