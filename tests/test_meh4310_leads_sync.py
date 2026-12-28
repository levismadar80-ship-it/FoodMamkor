"""MEH-4310 — GET /internal/leads-sync, the leads Google Sheet's pull.

Each test is named for the input it covers.
"""

from datetime import timedelta

from conftest import make_producer, make_user
from app.config import settings
from app.models.share_links import ShareLink
from app.utils.clock import utc_now

URL = "/internal/leads-sync"
GOOD = "x" * 40  # a placeholder of the minimum length and more


def _on(monkeypatch):
    monkeypatch.setattr(settings, "leads_sync_token", GOOD)


def _get(client, token=GOOD):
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
    assert _get(client, GOOD + "x").status_code == 401


def test_non_ascii_token_answers_401_not_500(client, monkeypatch):
    _on(monkeypatch)
    r = client.get(URL, headers={"X-Leads-Sync-Token": "טוקן".encode()})
    assert r.status_code == 401


def test_zero_businesses_is_an_empty_list(client, monkeypatch):
    _on(monkeypatch)
    r = client.get("/internal/leads-sync", headers={"X-Leads-Sync-Token": GOOD})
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
        # One claimed draft of each shape submission_missing_items branches
        # on: a delivery-only business (reads delivery_areas) and an organizer.
        p = make_producer(db, name=name, status="draft")
        p.has_physical_location = False
        p.offers_delivery = True
        p.delivery_nationwide = False
        org = make_producer(db, name=name + " מארגנת", status="draft")
        org.kind = "organizer"
        for owned in (p, org):
            u = make_user(db, role="producer")
            u.producer_id = owned.id
        db.commit()

    claimed("א")
    with count() as one:
        assert _get(client).status_code == 200
    for n in ("ב", "ג", "ד"):
        claimed(n)
    with count() as four:
        assert _get(client).status_code == 200
    assert len(one) > 0  # the listener saw the queries at all
    assert len(four) == len(one)


def test_short_secret_counts_as_unset(client, monkeypatch):
    monkeypatch.setattr(settings, "leads_sync_token", "a")
    assert _get(client, "a").status_code == 404


def test_whitespace_secret_counts_as_unset(client, monkeypatch):
    monkeypatch.setattr(settings, "leads_sync_token", "   \n")
    assert _get(client, "   ").status_code == 404


def test_secret_pasted_with_trailing_newline_still_works(client, monkeypatch):
    monkeypatch.setattr(settings, "leads_sync_token", GOOD + "\n")
    assert _get(client).status_code == 200


def test_answers_are_not_cached(client, monkeypatch):
    _on(monkeypatch)
    assert _get(client).headers["cache-control"] == "no-store"
    assert _get(client, "wrong").headers["cache-control"] == "no-store"


def test_eleventh_call_in_a_minute_is_429(client, monkeypatch):
    _on(monkeypatch)
    codes = [_get(client, "wrong").status_code for _ in range(11)]
    assert codes[:10] == [401] * 10
    assert codes[10] == 429


def test_timestamps_carry_utc_offset(client, db, monkeypatch):
    _on(monkeypatch)
    make_producer(db, name="זמן")
    body = _get(client).json()
    assert body["generated_at"].endswith("+00:00")
    assert _by_name(body)["זמן"]["created_at"].endswith("+00:00")


def test_live_url_for_approved_without_slug_and_organizer(client, db, monkeypatch):
    _on(monkeypatch)
    plain = make_producer(db, name="בלי סלאג", status="approved")
    org = make_producer(db, name="מארגנת בלי סלאג", status="approved")
    org.kind = "organizer"
    hidden = make_producer(db, name="מוסתרת", status="inactive")
    hidden.slug = "hidden-x"
    db.commit()
    rows = _by_name(_get(client).json())
    assert rows["בלי סלאג"]["live_url"].endswith(f"/producer/{plain.id}")
    assert rows["מארגנת בלי סלאג"]["live_url"] is None
    assert rows["מוסתרת"]["live_url"] is None


def test_unexpired_link_on_a_rejected_page_reads_expired(client, db, monkeypatch):
    """Reject clears claim_link_sent_at but leaves the share_links row; the
    claim route refuses it, so the sheet must not say «active»."""
    _on(monkeypatch)
    p = make_producer(db, name="נדחתה", status="rejected")
    db.add(
        ShareLink(
            code_hash="d" * 64,
            scope="producer_claim",
            producer_id=p.id,
            expires_at=utc_now() + timedelta(days=3),
        )
    )
    live = make_producer(db, name="פורסמה בהסכמה", status="approved")
    live.owner_invite_consent_note = "אישרה בוואטסאפ"
    live.claim_link_sent_at = utc_now()
    db.add(
        ShareLink(
            code_hash="e" * 64,
            scope="producer_claim",
            producer_id=live.id,
            expires_at=utc_now() + timedelta(days=3),
        )
    )
    db.commit()
    rows = _by_name(_get(client).json())
    assert rows["נדחתה"]["claim_link"] == "expired"
    assert rows["פורסמה בהסכמה"]["claim_link"] == "active"


def test_landline_goes_out_as_digits(client, db, monkeypatch):
    _on(monkeypatch)
    p = make_producer(db, name="קווי")
    p.phone = "03-555-1234"
    db.commit()
    assert _by_name(_get(client).json())["קווי"]["phones"] == ["035551234"]


def test_sentry_event_drops_the_secret_header():
    from app.sentry import _scrub_event_urls

    event = {
        "request": {
            "url": "https://x/internal/leads-sync",
            "headers": {
                "X-Leads-Sync-Token": GOOD,
                "X-Edge-Secret": "e" * 40,
                "Accept": "application/json",
            },
        }
    }
    _scrub_event_urls(event)
    headers = event["request"]["headers"]
    assert headers["X-Leads-Sync-Token"] == "[Filtered]"
    assert headers["X-Edge-Secret"] == "[Filtered]"
    assert headers["Accept"] == "application/json"


# ── MEH-4536: leads that came in through the site ──────────────────────────


def _lead(db, **kw):
    from app.models.admin_ops import OutreachLead

    lead = OutreachLead(**{"name": "ליד", "status": "new", **kw})
    db.add(lead)
    db.commit()
    return lead


def test_zero_leads_is_an_empty_list(client, monkeypatch):
    _on(monkeypatch)
    body = _get(client).json()
    assert body["leads"] == []
    assert body["leads_count"] == 0


def test_community_suggestion_goes_out_without_the_suggester(client, db, monkeypatch):
    _on(monkeypatch)
    _lead(
        db,
        name="מאפיית הדגמה",
        city="תל אביב-יפו",
        phone="050-111-2222",
        instagram="bakery_demo",
        source="community",
        suggested_by_name="רונית ממליצה",
        suggested_by_email="ronit@example.com",
        suggester_wants_update=True,
        suggestion_reason="לחם מחמצת מעולה",
    )
    r = _get(client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["leads_count"] == 1
    lead = body["leads"][0]
    assert lead["name"] == "מאפיית הדגמה"
    assert lead["city"] == "תל אביב-יפו"
    assert lead["phones"] == ["0501112222"]
    assert lead["instagram"] == "bakery_demo"
    assert lead["source"] == "community"
    assert lead["reason"] == "לחם מחמצת מעולה"
    # The suggester is a private person, not a lead: nothing of hers leaves.
    assert "ronit@example.com" not in r.text
    assert "רונית ממליצה" not in r.text
    # A business count that the script checks must not move with leads.
    assert body["count"] == len(body["businesses"]) == 0


def test_self_request_lead_and_manual_lead_both_go_out_oldest_first(
    client, db, monkeypatch
):
    _on(monkeypatch)
    first = _lead(db, name="ידני", source="manual")
    first.created_at = utc_now() - timedelta(days=2)
    _lead(db, name="ביקשו עמוד", source="self_request", notes="אינסטגרם: x")
    db.commit()
    leads = _get(client).json()["leads"]
    assert [x["name"] for x in leads] == ["ידני", "ביקשו עמוד"]
    assert leads[1]["source"] == "self_request"
    assert leads[1]["notes"] == "אינסטגרם: x"


def test_lead_prefill_token_never_goes_out(client, db, monkeypatch):
    _on(monkeypatch)
    _lead(db, name="עם קישור", prefill_token="t" * 40)
    r = _get(client)
    assert "t" * 40 not in r.text
    assert r.json()["leads"][0]["phones"] == []


def test_a_typed_formula_reaches_the_sheet_as_text(client, db, monkeypatch):
    _on(monkeypatch)
    make_producer(db, name="=1+1", status="draft")
    make_producer(db, name="לחם = אהבה", status="draft")
    assert set(_by_name(_get(client).json())) == {"'=1+1", "לחם = אהבה"}
