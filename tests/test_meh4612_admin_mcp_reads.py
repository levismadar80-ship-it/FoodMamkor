"""MEH-4612 items 8 and 9: the admin MCP read tools speak Hebrew statuses and
Israel time, link to the right section, and show the queue and a business in
full. Held here, by behaviour:
- status_he equals the words frontend/messages/he.json gives the admin screens;
- every datetime is Israel time with an offset;
- a pending row says whether it may be a duplicate, what it still lacks, its
  risk score and its resubmission date;
- admin_get_business lists categories, products, upcoming events, images and
  whether orders are on, each list capped;
- admin_search_businesses matches instagram, website and contact email and
  returns the total before the limit.
"""

from __future__ import annotations

import json
from datetime import time, timedelta
from pathlib import Path

import pytest

from app.models import Event, Product
from app.models.admin_ops import OutreachLead
from app.models.product_orders import ProducerOrderSettings
from app.services import mcp_admin_reads
from app.utils.clock import israel_today, utc_now
from tests.conftest import make_category, make_producer
from tests.test_admin_mcp import _admin, _call, _connect_admin, admin_on  # noqa: F401

HE = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/messages/he.json").read_text(
        encoding="utf-8"
    )
)


@pytest.fixture
def token(client, db, admin_on):  # noqa: F811 — the fixture imported above
    _, tokens = _connect_admin(client, _admin(db))
    return tokens["access_token"]


def _out(client, token, name, args=None):
    result = _call(client, token, name, args)
    assert not result.get("isError"), result
    return json.loads(result["content"][0]["text"])


def test_status_words_equal_the_admin_screens_json():
    assert (
        mcp_admin_reads.PRODUCER_STATUS_HE == HE["admin"]["producers"]["status_label"]
    )
    assert mcp_admin_reads.LEAD_STATUS_HE == HE["admin"]["outreach"]["status"]


def test_queue_search_and_detail_carry_status_he(client, db, token):
    pending = make_producer(db, status="pending", name="ממתינה")
    draft = make_producer(db, status="draft", name="טיוטה")
    db.commit()
    queue = _out(client, token, "list_pending_businesses")
    assert queue["businesses"][0]["status_he"] == "ממתינה לאישור האדמין"
    found = _out(client, token, "admin_search_businesses", {"query": "טיוטה"})
    assert found["businesses"][0]["status_he"] == "טיוטה"
    one = _out(client, token, "admin_get_business", {"business_id": str(pending.id)})
    assert one["status_he"] == "ממתינה לאישור האדמין"
    assert draft.id


def test_leads_carry_status_he(client, db, token):
    db.add(OutreachLead(name="ליד", status="contacted"))
    db.commit()
    out = _out(client, token, "search_leads")
    assert out["leads"][0]["status_he"] == "פניתי"


def test_timestamps_are_israel_time_with_an_offset(client, db, token):
    p = make_producer(db, status="pending")
    p.created_at = utc_now().replace(hour=22, minute=30, tzinfo=None)
    p.submitted_for_review_at = p.created_at
    db.commit()
    queue = _out(client, token, "list_pending_businesses")
    stamp = queue["businesses"][0]["created_at"]
    assert stamp[-6:] in ("+02:00", "+03:00"), stamp
    one = _out(client, token, "admin_get_business", {"business_id": str(p.id)})
    assert one["submitted_for_review_at"][-6:] in ("+02:00", "+03:00")


def test_event_start_is_hh_mm_israel_time(client, db, token):
    p = make_producer(db, status="draft")
    db.add(
        Event(
            producer_id=p.id,
            title="סדנה",
            event_date=israel_today() + timedelta(days=3),
            event_time=time(18, 5),
            category="טעימות",
            city="חיפה",
        )
    )
    db.commit()
    one = _out(client, token, "admin_get_business", {"business_id": str(p.id)})
    assert one["events"][0]["start_time"] == "18:05"
    assert one["upcoming_events"][0]["start_time"] == "18:05"


def test_edit_links_point_at_sections_the_frontend_has(client, db, token):
    p = make_producer(db, status="draft")
    db.commit()
    one = _out(client, token, "admin_get_business", {"business_id": str(p.id)})
    links = one["edit_links"]
    page = (
        Path(__file__).resolve().parents[1]
        / "frontend/app/[locale]/admin/producers/[id]/edit/page.js"
    ).read_text(encoding="utf-8")
    assert set(links) >= {"products", "events", "orders", "owner"}
    tabs = next(line for line in page.splitlines() if line.startswith("const TABS"))
    for section, url in links.items():
        assert url.endswith(f"/admin/producers/{p.id}/edit?tab={section}")
        # source text on purpose: nothing runs the page here (testing.md)
        assert f'"{section}"' in tabs


def test_queue_row_has_duplicate_missing_risk_and_resubmission(client, db, token):
    a = make_producer(db, status="pending", name="חוות שמש")
    b = make_producer(db, status="approved", name="חוות  שמש")
    a.risk_score = 42
    a.resubmitted_at = utc_now().replace(tzinfo=None)
    db.commit()
    row = _out(client, token, "list_pending_businesses")["businesses"][0]
    assert row["possible_duplicate"] is True
    assert row["duplicate_ids"] == [str(b.id)]
    assert "images" in row["missing"] or "image" in " ".join(row["missing"]).lower()
    assert row["risk_score"] == 42
    assert row["resubmitted_at"][-6:] in ("+02:00", "+03:00")


def test_a_unique_queue_row_is_not_a_duplicate(client, db, token):
    make_producer(db, status="pending", name="ייחודית לגמרי")
    db.commit()
    row = _out(client, token, "list_pending_businesses")["businesses"][0]
    assert row["possible_duplicate"] is False
    assert row["duplicate_ids"] == []
    assert row.get("risk_score") is None
    assert row.get("resubmitted_at") is None


def test_get_business_in_full(client, db, token):
    cat = make_category(db, name="גבינות")
    p = make_producer(db, status="pending", category=cat, images=["https://x/1.jpg"])
    db.add(Product(producer_id=p.id, name="ריבה", price_min=12, price_max=12))
    db.add(
        Event(
            producer_id=p.id,
            title="בעבר",
            event_date=israel_today() - timedelta(days=2),
            category="טעימות",
            city="חיפה",
        )
    )
    db.add(ProducerOrderSettings(producer_id=p.id, enabled=True))
    db.commit()
    one = _out(client, token, "admin_get_business", {"business_id": str(p.id)})
    assert one["category_names"] == ["גבינות"]
    assert one["product_rows"][0]["name"] == "ריבה"
    assert one["product_rows"][0]["price_min"] == 12
    assert one["upcoming_events"] == []
    assert one["images_count"] == 1
    assert one["orders_enabled"] is True
    assert isinstance(one["missing"], list)


def test_orders_are_off_without_a_settings_row(client, db, token):
    p = make_producer(db, status="draft")
    db.commit()
    one = _out(client, token, "admin_get_business", {"business_id": str(p.id)})
    assert one["orders_enabled"] is False


def test_lists_are_capped(client, db, token, monkeypatch):
    monkeypatch.setattr(mcp_admin_reads, "MAX_LISTED", 2)
    p = make_producer(db, status="draft")
    for i in range(4):
        db.add(Product(producer_id=p.id, name=f"מוצר {i}"))
        db.add(
            Event(
                producer_id=p.id,
                title=f"אירוע {i}",
                event_date=israel_today() + timedelta(days=i + 1),
                category="טעימות",
                city="חיפה",
            )
        )
    db.commit()
    one = _out(client, token, "admin_get_business", {"business_id": str(p.id)})
    assert len(one["product_rows"]) == 2
    assert len(one["upcoming_events"]) == 2


def test_search_matches_instagram_website_email_and_counts_total(client, db, token):
    a = make_producer(db, status="approved", name="אחת")
    b = make_producer(db, status="approved", name="שתיים")
    c = make_producer(db, status="approved", name="שלוש")
    a.instagram = "Honey_Farm"
    b.website = "https://honeyfarm.example"
    c.contact_email = "HONEY@farm.example"
    make_producer(db, status="approved", name="אחרת")
    db.commit()
    out = _out(client, token, "admin_search_businesses", {"query": "honey", "limit": 2})
    assert out["total"] == 3
    assert out["count"] == 2
    full = _out(client, token, "admin_search_businesses", {"query": "honey"})
    assert {r["name"] for r in full["businesses"]} == {"אחת", "שתיים", "שלוש"}


def test_the_queue_reads_a_fixed_number_of_times_whatever_its_length(client, db, token):
    """The per-row facts behind `missing` are read for the whole page in one
    query each (admin_draft_missing.missing_items_for), not once per row."""
    from sqlalchemy import event

    from app.database import engine

    def selects_for(n: int) -> int:
        for i in range(n):
            make_producer(db, status="pending", name=f"בית עסק בדיקה {i} {n}")
        seen: list[str] = []

        def cap(conn, cursor, statement, *a):
            if statement.lstrip().upper().startswith("SELECT"):
                seen.append(statement)

        event.listen(engine, "before_cursor_execute", cap)
        try:
            _out(client, token, "list_pending_businesses")
        finally:
            event.remove(engine, "before_cursor_execute", cap)
        return len(seen)

    _out(client, token, "list_pending_businesses")  # first-call reads
    few = selects_for(2)
    many = selects_for(8)
    assert many == few, (few, many)
