"""Cursor paging on GET /producers (MEH-2109, Ora scan 10/12; Sapir «תעשה את זה, אנחנו נגדל»).

Offset paging repeats a business when one is added between two pages: the new
row lands on page 1 and pushes the last row of page 1 onto page 2. A cursor
pins the list to the moment the first page was read, so a reader walking the
pages sees every business once.
"""

import base64
import json
from datetime import datetime, timedelta, timezone

import pytest

from app.services import list_cursor
from tests.conftest import make_producer


def _names(reply):
    return [p["name"] for p in reply.json()]


def _seed(db, n):
    base = datetime.now(timezone.utc) - timedelta(days=1)
    for i in range(n):
        p = make_producer(db, name=f"עסק מספר {i:02d}")
        p.created_at = base + timedelta(minutes=i)
    db.commit()


def test_a_page_with_more_after_it_names_the_next_cursor(client, db):
    _seed(db, 5)
    first = client.get("/producers?limit=2")
    assert first.status_code == 200
    cursor = first.headers["X-Next-Cursor"]
    assert first.headers["Link"].endswith('>; rel="next"')
    assert f"cursor={cursor}" in first.headers["Link"]
    # The public address, never the internal host the edge proxy called.
    assert first.headers["Link"].startswith("<https://mehamakor.co.il/api/producers?")
    assert "limit=2" in first.headers["Link"]
    second = client.get(f"/producers?limit=2&cursor={cursor}")
    assert second.status_code == 200
    assert not set(_names(first)) & set(_names(second))


def test_the_last_page_names_no_cursor(client, db):
    _seed(db, 3)
    reply = client.get("/producers?limit=5")
    assert len(reply.json()) == 3
    assert "X-Next-Cursor" not in reply.headers
    assert "Link" not in reply.headers


def test_walking_the_cursor_sees_every_business_once_while_one_is_added(client, db):
    _seed(db, 5)
    seen = []
    reply = client.get("/producers?limit=2")
    seen += _names(reply)
    # A business joins between page 1 and page 2 (newest first: it would be
    # row 1 and push a row of page 1 onto page 2).
    make_producer(db, name="עסק חדש שהצטרף")
    db.commit()
    while "X-Next-Cursor" in reply.headers:
        reply = client.get(
            f"/producers?limit=2&cursor={reply.headers['X-Next-Cursor']}"
        )
        seen += _names(reply)
    assert sorted(seen) == sorted(f"עסק מספר {i:02d}" for i in range(5))


def test_control_offset_paging_repeats_a_row_when_one_is_added(client, db):
    """Control: the same walk by offset shows the problem the cursor solves.
    Newest first, so the business that joins lands on top."""
    _seed(db, 5)
    page1 = _names(client.get("/producers?sort=newest&limit=2&offset=0"))
    make_producer(db, name="עסק חדש שהצטרף")
    db.commit()
    page2 = _names(client.get("/producers?sort=newest&limit=2&offset=2"))
    assert set(page1) & set(page2)


def test_a_business_created_in_the_same_second_before_page_one_is_not_skipped(
    client, db, monkeypatch
):
    """Page 1 is read 0.3 s after a business is created, in the same second.
    With a whole-second snapshot the next pages left it out, so the offset
    skipped a row."""
    _seed(db, 3)
    second = datetime.now(timezone.utc).replace(microsecond=100_000)
    late = make_producer(db, name="עסק שנוסף באותה שנייה")
    late.created_at = second.replace(tzinfo=None)
    db.commit()

    class _Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return second + timedelta(milliseconds=300)

    monkeypatch.setattr("app.routers.producers.datetime", _Clock)
    seen = []
    reply = client.get("/producers?limit=2")
    seen += _names(reply)
    while "X-Next-Cursor" in reply.headers:
        reply = client.get(
            f"/producers?limit=2&cursor={reply.headers['X-Next-Cursor']}"
        )
        seen += _names(reply)
    assert sorted(seen) == sorted(
        [f"עסק מספר {i:02d}" for i in range(3)] + ["עסק שנוסף באותה שנייה"]
    )


def _raw_cursor(payload):
    raw = json.dumps(payload).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


@pytest.mark.parametrize(
    "payload",
    [
        {"o": 10**30, "t": 1},  # was a 500: bigint out of range
        {"o": list_cursor.OFFSET_MAX + 1, "t": 1},
        {"o": True, "t": True},  # a JSON true is an int to isinstance
        {"o": -1, "t": 1},
        {"o": 0, "t": 253402297200000000},  # year 9999: was a 500, no Israel day
        {"o": 0, "t": -62135596800000000},  # year 1
        [1, 2],
    ],
)
def test_a_hand_made_cursor_out_of_bounds_is_a_hebrew_422(client, payload):
    reply = client.get(f"/producers?cursor={_raw_cursor(payload)}")
    assert reply.status_code == 422
    assert reply.json()["detail"]["code"] == "bad_cursor"
    assert "הסמן" in reply.json()["detail"]["message"]


def test_a_broken_cursor_is_a_hebrew_422(client):
    reply = client.get("/producers?cursor=not-a-cursor")
    assert reply.status_code == 422
    assert any("֐" <= ch <= "׿" for ch in reply.json()["detail"]["message"])


def test_the_public_spec_offers_the_cursor(client):
    spec = client.get("/openapi-public.json").json()
    params = {p["name"] for p in spec["paths"]["/producers"]["get"]["parameters"]}
    assert "cursor" in params
