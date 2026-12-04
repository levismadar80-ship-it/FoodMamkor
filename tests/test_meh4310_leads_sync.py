"""MEH-4310 — GET /internal/leads-sync, the leads Google Sheet's pull.

Each test is named for the input it covers.
"""

from datetime import timedelta

from conftest import make_producer, make_user
from app.config import settings
from app.models.share_links import ShareLink
from app.utils.clock import utc_now

URL = "/internal/leads-sync"
SECRET = "s3cret-leads-sync-token-for-tests"


def _on(monkeypatch):
    monkeypatch.setattr(settings, "leads_sync_token", SECRET)


def _get(client, token=SECRET):
    headers = {"X-Leads-Sync-Token": token} if token is not None else {}
    return client.get("/internal/leads-sync", headers=headers)


def _by_name(body):
    return {b["name"]: b for b in body["businesses"]}


def test_unset_secret_answers_404_even_with_a_token(client, monkeypatch):
    monkeypatch.setattr(settings, "leads_sync_token", "")
    assert _get(client, "anything").status_code == 404


def test_missing_header_answers_401(client, monkeypatch):
    _on(monkeypatch)
    assert _get(client, None).status_code == 401


def test_wrong_token_answers_401(client, monkeypatch):
    _on(monkeypatch)
    assert _get(client, SECRET + "x").status_code == 401


def test_non_ascii_token_answers_401_not_500(client, monkeypatch):
    _on(monkeypatch)
    r = client.get(URL, headers={"X-Leads-Sync-Token": "טוקן".encode()})
    assert r.status_code == 401


def test_zero_businesses_is_an_empty_list(client, monkeypatch):
    _on(monkeypatch)
    r = client.get("/internal/leads-sync", headers={"X-Leads-Sync-Token": SECRET})
    assert r.status_code == 200, r.text
    assert r.json()["count"] == 0
    assert r.json()["businesses"] == []


def test_live_business_has_live_url_and_normalised_phone(client, db, monkeypatch):
    _on(monkeypatch)
    p = make_producer(db, name="דבש בדיקה", status="approved")
    p.slug = "honey-test"
    p.phone = "+972 50-123-4567"
    db.commit()
    row = _by_name(_get(client).json())["דבש בדיקה"]
    assert row["status"] == "approved"
    assert row["live_url"].endswith("/honey-test")
    assert row["phones"] == ["0501234567"]
    assert row["has_owner"] is False


def test_draft_has_no_live_url(client, db, monkeypatch):
    _on(monkeypatch)
    p = make_producer(db, name="טיוטה", status="draft")
    p.slug = "draft-x"
    db.commit()
    row = _by_name(_get(client).json())["טיוטה"]
    assert row["live_url"] is None


def test_test_business_is_left_out(client, db, monkeypatch):
    _on(monkeypatch)
    p = make_producer(db, name="עסק בדיקה פנימי")
    p.is_test = True
    db.commit()
    assert "עסק בדיקה פנימי" not in _by_name(_get(client).json())


def test_claimed_draft_reports_owner_and_missing_items_without_identity(
    client, db, monkeypatch
):
    _on(monkeypatch)
    p = make_producer(db, name="נקלטה", status="draft")
    u = make_user(db, role="producer", email="owner-4310@example.com", name="בעלת העסק")
    u.producer_id = p.id
    db.commit()
    body = _get(client).json()
    row = _by_name(body)["נקלטה"]
    assert row["has_owner"] is True
    assert row["claim_link"] == "owner"
    assert row["draft_missing"]  # an empty make_producer draft lacks image, product…
    text = str(body)
    assert "owner-4310@example.com" not in text
    assert "בעלת העסק" not in text
    assert set(row) == {
        "id",
        "name",
        "slug",
        "kind",
        "status",
        "phones",
        "has_owner",
        "draft_missing",
        "claim_link",
        "live_url",
        "created_at",
        "updated_at",
    }


def test_claim_link_states_none_active_expired(client, db, monkeypatch):
    _on(monkeypatch)
    none = make_producer(db, name="בלי קישור", status="draft")
    active = make_producer(db, name="קישור פעיל", status="draft")
    expired = make_producer(db, name="קישור שפג", status="draft")
    now = utc_now()
    db.add(
        ShareLink(
            code_hash="a" * 64,
            scope="producer_claim",
            producer_id=active.id,
            expires_at=now + timedelta(days=3),
        )
    )
    db.add(
        ShareLink(
            code_hash="b" * 64,
            scope="producer_claim",
            producer_id=expired.id,
            expires_at=now - timedelta(days=1),
        )
    )
    # A preview link is not a claim link.
    db.add(
        ShareLink(
            code_hash="c" * 64,
            scope="draft_preview",
            producer_id=none.id,
            expires_at=now + timedelta(days=3),
        )
    )
    db.commit()
    rows = _by_name(_get(client).json())
    assert rows["בלי קישור"]["claim_link"] == "none"
    assert rows["קישור פעיל"]["claim_link"] == "active"
    assert rows["קישור שפג"]["claim_link"] == "expired"


def test_legacy_claim_stamp_without_short_link_uses_ttl(client, db, monkeypatch):
    _on(monkeypatch)
    old = make_producer(db, name="ישן", status="draft")
    old.claim_link_sent_at = utc_now() - timedelta(days=30)
    db.commit()
    assert _by_name(_get(client).json())["ישן"]["claim_link"] == "expired"


def test_query_count_does_not_grow_with_businesses(client, db, monkeypatch):
    from contextlib import contextmanager

    from sqlalchemy import event

    from app.database import engine

    @contextmanager
    def count():
        seen = []

        def cap(conn, cursor, statement, *a):
            if statement.lstrip().upper().startswith("SELECT"):
                seen.append(statement)

        event.listen(engine, "before_cursor_execute", cap)
        try:
            yield seen
        finally:
            event.remove(engine, "before_cursor_execute", cap)

    _on(monkeypatch)

    def claimed(name):
        p = make_producer(db, name=name, status="draft")
        u = make_user(db, role="producer")
        u.producer_id = p.id
        db.commit()

    claimed("א")
    with count() as one:
        assert _get(client).status_code == 200
    for n in ("ב", "ג", "ד"):
        claimed(n)
    with count() as four:
        assert _get(client).status_code == 200
    assert len(four) == len(one)
