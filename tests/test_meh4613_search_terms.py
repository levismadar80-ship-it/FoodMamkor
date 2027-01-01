"""
Module:   test_meh4613_search_terms
Purpose:  «מה חיפשו כשמצאו אתכם»: the browser reports which businesses a site
          search showed (POST /producers/search-impressions), a card link
          carries the term (`st`) to the view and contact beacons, and the
          owner reads the funnel per term in GET /producers/me/analytics as
          `search_terms`, with a rare term hidden as «פחות מ-5».
Related:  backend/app/services/search_terms.py · routers/producers.py ·
          services/analytics.py (EventContext.search_term → add_step).
History:  MEH-4613 (creation).
"""

from __future__ import annotations

from datetime import date

import pytest

from app.models import ProducerSearchTermMonthly
from app.services.search_terms import (
    normalize_term,
    record_shown,
    search_terms_summary,
)
from tests.conftest import auth_header, make_producer, make_user

URL = "/producers/me/analytics"
BROWSER = {"user-agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0"}


def _business(db, name="מחלבת הגליל"):
    producer = make_producer(db, name=name)
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _impressions(client, term, ids, headers=BROWSER):
    return client.post(
        "/producers/search-impressions",
        json={"search_term": term, "producer_ids": [str(i) for i in ids]},
        headers=headers,
    )


def _row(db, producer_id, term):
    db.expire_all()
    return (
        db.query(ProducerSearchTermMonthly)
        .filter_by(producer_id=producer_id, term=term)
        .one_or_none()
    )


def test_normalize_keeps_words_and_drops_what_could_be_contact_details():
    assert normalize_term("  גבינת   עיזים ") == "גבינת עיזים"
    assert normalize_term("Goat CHEESE") == "goat cheese"
    assert normalize_term("א") is None
    assert normalize_term("050-1234567") is None
    assert normalize_term("a@b.co") is None
    assert normalize_term("רחוב הרצל/ 3") is None
    assert normalize_term(None) is None
    assert len(normalize_term("ש" * 90)) == 60


@pytest.mark.parametrize("words", ["ש" * 59, "ש" * 60, "Goat ש " * 9])
@pytest.mark.parametrize(
    "tail", ["050", "a@b.co", "/", "\\", "٠٥٠", "０５０", "⁰⁵⁰", "a＠b", "／"]
)
def test_the_part_past_what_is_kept_is_checked_too(words, tail):
    kept = normalize_term(words)
    assert kept == " ".join(words.lower().split())[:60].strip()
    assert normalize_term(f"{words} {tail}") is None
    assert normalize_term(f"{words} {tail} {words}") is None


def test_a_long_search_with_a_phone_past_the_kept_part_is_not_shown(client, db):
    producer, _ = _business(db)
    long = "ש" * 60
    resp = _impressions(client, f"{long} 050-1234567", [producer.id])
    assert resp.status_code == 204
    assert _row(db, producer.id, long) is None
    assert _impressions(client, long, [producer.id]).status_code == 204
    assert _row(db, producer.id, long).shown == 1


def test_a_search_counts_shown_then_a_card_click_and_a_contact(client, db):
    producer, _ = _business(db)
    assert _impressions(client, "גבינות", [producer.id]).status_code == 204
    assert _impressions(client, "גבינות", [producer.id]).status_code == 204
    resp = client.post(
        f"/producers/{producer.id}/view",
        json={"referrer": "producers-index", "search_term": "גבינות"},
        headers=BROWSER,
    )
    assert resp.status_code == 204
    resp = client.post(
        f"/producers/{producer.id}/contact-click",
        json={"method": "phone", "search_term": "גבינות"},
        headers=BROWSER,
    )
    assert resp.status_code in (200, 204), resp.text
    resp = client.post(
        f"/producers/{producer.id}/whatsapp-click",
        json={"search_term": "גבינות"},
        headers=BROWSER,
    )
    assert resp.status_code in (200, 204), resp.text
    row = _row(db, producer.id, "גבינות")
    assert (row.shown, row.clicked, row.contacted) == (2, 1, 2)


def test_a_click_alone_never_creates_a_term(client, db):
    producer, _ = _business(db)
    client.post(
        f"/producers/{producer.id}/view",
        json={"referrer": "producers-index", "search_term": "מילה שלא חיפשו"},
        headers=BROWSER,
    )
    assert _row(db, producer.id, "מילה שלא חיפשו") is None


def test_the_owner_own_visit_does_not_count_a_click(client, db):
    producer, owner = _business(db)
    _impressions(client, "דבש", [producer.id])
    client.post(
        f"/producers/{producer.id}/view",
        json={"referrer": "producers-index", "search_term": "דבש"},
        headers={**BROWSER, **auth_header(owner)},
    )
    assert _row(db, producer.id, "דבש").clicked == 0


def test_bots_unsafe_terms_and_unapproved_businesses_count_nothing(client, db):
    producer, _ = _business(db)
    pending = make_producer(db, name="ממתין", status="pending")
    bot = {"user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)"}
    assert (
        _impressions(client, "שמן זית", [producer.id], headers=bot).status_code == 204
    )
    assert _impressions(client, "0501234567", [producer.id]).status_code == 204
    assert _impressions(client, "שמן זית", [pending.id]).status_code == 204
    db.expire_all()
    assert db.query(ProducerSearchTermMonthly).count() == 0


def test_the_owner_sees_terms_with_rare_ones_hidden(client, db):
    producer, owner = _business(db)
    for _ in range(6):
        record_shown(db, [producer.id], "גבינות")
    record_shown(db, [producer.id], "לבנה")
    resp = client.get(URL, headers=auth_header(owner))
    assert resp.status_code == 200, resp.text
    terms = resp.json()["search_terms"]
    assert terms["this_month"] == [
        {"term": "גבינות", "shown": 6, "clicked": 0, "contacted": 0},
        {"term": "לבנה", "rare": True},
    ]
    assert terms["last_month"] == []


def test_last_month_is_read_from_the_first_of_the_previous_month(db):
    producer, _ = _business(db)
    db.add(
        ProducerSearchTermMonthly(
            producer_id=producer.id, month=date(2026, 11, 1), term="ריבה", shown=7
        )
    )
    db.commit()
    summary = search_terms_summary(db, producer.id, today=date(2026, 12, 1))
    assert summary["this_month"] == []
    assert summary["last_month"][0]["term"] == "ריבה"


def test_in_a_full_month_a_new_term_replaces_the_least_searched(
    client, db, monkeypatch
):
    monkeypatch.setattr("app.services.search_terms.MAX_TERMS_PER_MONTH", 2)
    full, _ = _business(db)
    other, _ = _business(db, name="מאפיית הבוקר")
    for term in ("לחם", "לחם", "גבינה"):
        _impressions(client, term, [full.id])
    _impressions(client, "עוגות", [full.id, other.id])
    _impressions(client, "לחם", [full.id])
    kept = {
        (r.producer_id, r.term): r.shown for r in db.query(ProducerSearchTermMonthly)
    }
    assert kept == {
        (full.id, "לחם"): 3,
        (full.id, "עוגות"): 1,
        (other.id, "עוגות"): 1,
    }
