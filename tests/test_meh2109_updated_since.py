"""`updated_since` on GET /producers (MEH-2109, Sapir 10/12 «תעשה את הכל»).

An agent that keeps its own copy of the catalog asks only for the businesses
that changed since its last sync. "Changed" is the same signal the sitemap's
<lastmod> uses: `producers.updated_at` (any save of the business row), or
`created_at` for a business never edited since it joined.
"""

from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from tests.conftest import make_producer

NOW = datetime.now(timezone.utc)


def _names(reply):
    assert reply.status_code == 200, reply.text
    return sorted(p["name"] for p in reply.json())


def _at(value):
    return quote(value.isoformat())


def _seed(db):
    old = make_producer(db, name="ישן ולא נערך")
    old.created_at = (NOW - timedelta(days=30)).replace(tzinfo=None)
    edited = make_producer(db, name="ישן ונערך אתמול")
    edited.created_at = (NOW - timedelta(days=30)).replace(tzinfo=None)
    new = make_producer(db, name="חדש מאתמול")
    new.created_at = (NOW - timedelta(days=1)).replace(tzinfo=None)
    db.commit()
    # Set after the commit: onupdate would overwrite it inside the same flush.
    db.execute(
        type(edited)
        .__table__.update()
        .where(type(edited).id == edited.id)
        .values(updated_at=NOW - timedelta(days=1))
    )
    db.execute(
        type(old)
        .__table__.update()
        .where(type(old).id.in_([old.id, new.id]))
        .values(updated_at=None)
    )
    db.commit()


def test_only_businesses_changed_or_added_since_come_back(client, db):
    _seed(db)
    since = NOW - timedelta(days=2)
    reply = client.get(f"/producers?updated_since={_at(since)}")
    assert _names(reply) == ["חדש מאתמול", "ישן ונערך אתמול"]
    assert reply.headers["X-Total-Count"] == "2"


def test_without_the_parameter_the_list_is_whole(client, db):
    _seed(db)
    assert len(_names(client.get("/producers"))) == 3


def test_a_time_after_every_change_returns_nothing(client, db):
    _seed(db)
    reply = client.get(f"/producers?updated_since={_at(NOW + timedelta(hours=1))}")
    assert _names(reply) == []


def test_a_time_without_a_zone_is_read_as_utc(client, db):
    _seed(db)
    naive = (NOW - timedelta(days=2)).replace(tzinfo=None).isoformat()
    reply = client.get(f"/producers?updated_since={naive}")
    assert _names(reply) == ["חדש מאתמול", "ישן ונערך אתמול"]


def test_a_broken_time_is_a_422(client):
    reply = client.get("/producers?updated_since=yesterday")
    assert reply.status_code == 422


def test_the_public_spec_documents_updated_since(client):
    spec = client.get("/openapi-public.json").json()
    params = spec["paths"]["/producers"]["get"]["parameters"]
    assert "updated_since" in {p["name"] for p in params}


def test_a_time_with_an_offset_is_converted_to_utc(client, db):
    _seed(db)
    # 2 days ago, written in Israel winter time (+02:00).
    local = (NOW - timedelta(days=2)).astimezone(timezone(timedelta(hours=2)))
    reply = client.get(f"/producers?updated_since={_at(local)}")
    assert _names(reply) == ["חדש מאתמול", "ישן ונערך אתמול"]


def test_the_cursor_walk_keeps_the_filter_when_it_is_sent_again(client, db):
    _seed(db)
    since = _at(NOW - timedelta(days=2))
    first = client.get(f"/producers?updated_since={since}&limit=1")
    cursor = first.headers["X-Next-Cursor"]
    second = client.get(f"/producers?updated_since={since}&limit=1&cursor={cursor}")
    assert sorted(_names(first) + _names(second)) == ["חדש מאתמול", "ישן ונערך אתמול"]
    assert "X-Next-Cursor" not in second.headers
