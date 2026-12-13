"""MEH-1291 (Chunk B) — Producer.updated_at freshness signal.

Guards the two load-bearing properties of the "עודכן לאחרונה" line on the
public producer page:

1. **Honest signal** — a producer that has never been edited exposes
   `updated_at = null`, so the page renders nothing (no backfill, no
   server_default; the Chunk A migration a3f1c9d2e4b7 added the column
   nullable).
2. **Stamp fires on a real edit** — the owner edit path
   (`producer_me.py:update_my_producer`) loads the ORM object, `setattr`s
   the changed fields, and `commit`s, so the model-level
   `onupdate=func.now()` (models.py:186) stamps `updated_at`. This is the
   regression guard flagged in the MEH-1291 Chunk A review: a bulk
   `session.execute(update(Producer)...)` path would silently skip the
   stamp — this test locks in the object-mutation contract.

Both assertions also cover the public exposure — `updated_at` must be a
field on `ProducerDetailOut` (schemas.py) or the GET below would 200 with
the key absent.

REUSES: tests/test_verified_email_enforcement.py — the producer-owner
wiring (make_producer + make_user role=producer + user.producer_id).
"""

from sqlalchemy import update

from app.models.models import Producer
from conftest import auth_header, make_producer, make_user


def test_untouched_producer_exposes_null_updated_at(client, db):
    """A never-edited producer: column present in the response, value null."""
    producer = make_producer(db, name="חוות ללא עריכה")

    r = client.get(f"/producers/{producer.id}")

    assert r.status_code == 200
    body = r.json()
    # Exposure: the field must exist on ProducerDetailOut...
    assert "updated_at" in body
    # ...and stay null until a real edit (honest freshness signal).
    assert body["updated_at"] is None


def test_owner_edit_stamps_updated_at(client, db):
    """PUT /producers/me mutates the ORM object -> onupdate=func.now() fires."""
    producer = make_producer(db, name="חוות עם עריכה")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()

    r = client.put(
        "/producers/me",
        json={"description": "תיאור מעודכן על ידי הבעלים"},
        headers=auth_header(owner),
    )
    assert r.status_code == 200

    detail = client.get(f"/producers/{producer.id}")
    assert detail.status_code == 200
    # The edit stamped updated_at; the public page will now render the line.
    assert detail.json()["updated_at"] is not None


def test_admin_edit_stamps_updated_at(client, db):
    """PUT /admin/producers/{id} is the same setattr+commit path -> stamp fires.

    Guards the admin path against a future refactor to a bulk
    `update()` execute (which would skip the ORM onupdate).
    """
    producer = make_producer(db, name="חוות בעריכת אדמין")
    admin = make_user(db, role="admin")

    r = client.put(
        f"/admin/producers/{producer.id}",
        json={"description": "תיאור מעודכן על ידי מנהלת"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200

    detail = client.get(f"/producers/{producer.id}")
    assert detail.status_code == 200
    assert detail.json()["updated_at"] is not None


def test_list_endpoint_carries_updated_at(client, db):
    """MEH-4455: updated_at is on ProducerListOut too (the detail inherits it),
    because sitemap.js emits it as <lastmod>. Untouched row -> null."""
    make_producer(db, name="חוות ברשימה")  # approved -> appears in the public list

    r = client.get("/producers")

    assert r.status_code == 200
    body = r.json()
    assert isinstance(body, list) and body
    assert "updated_at" in body[0]
    assert body[0]["updated_at"] is None


def test_send_stamps_do_not_move_updated_at(db):
    """MEH-4455: the weekly-summary and freshness-email claims are bulk
    UPDATEs, and SQLAlchemy applies onupdate to those too. A send stamp is not
    a page edit, so each one holds updated_at, or every business would show a
    fresh <lastmod> (and «עודכן לאחרונה») every week with nothing changed."""
    from datetime import UTC, datetime

    from app.services import page_freshness, weekly_owner_summary

    producer = make_producer(db, name="חוות חותמת")
    held = datetime(2026, 1, 1, tzinfo=UTC)
    db.execute(
        update(Producer).where(Producer.id == producer.id).values(updated_at=held)
    )
    db.commit()
    now = datetime(2026, 12, 8, 9, 0, tzinfo=UTC)

    for module in (weekly_owner_summary, page_freshness):
        module._unclaim(db, producer.id, now, None)  # no-op WHERE miss is fine
        module._claim(db, producer.id, now)
        module._unclaim(db, producer.id, now, None)
        db.expire_all()
        assert db.get(Producer, producer.id).updated_at == held, module.__name__
