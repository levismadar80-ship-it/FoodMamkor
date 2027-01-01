"""GET /admin/approvals: the one list of what waits for the admin.

What must hold: every kind is there at 0 / 1 / many; reports come first and
several about one thing are one item; what is the owner's turn is not on the
list; and a decision about something that changed since the list was read is
refused, for the two routes this list added a check to.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.models import Product, Report
from app.models.catalog_sync import CatalogConnection
from app.models.models import (
    CategoryRequest,
    KashrutBadgeRequest,
    ProducerNameChangeRequest,
)
from app.services.catalog_ingest import HOLD_PRICE
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user
from test_experiences import _make_experience
from test_meh997_admin_recipes_badge import _make_recipe

NOW = datetime(2026, 12, 30, 9, 0, tzinfo=UTC)


@pytest.fixture
def admin(db):
    return auth_header(make_user(db, role="admin", email=f"a{uuid4().hex[:6]}@t.com"))


def _list(client, admin):
    resp = client.get("/admin/approvals", headers=admin)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == len(body["items"])
    keys = [i["key"] for i in body["items"]]
    assert len(keys) == len(set(keys))
    return body["items"]


def _shop(db, **extra):
    return make_producer(db, name=f"עסק {uuid4().hex[:6]}", **extra)


def _save(db, *rows):
    db.add_all(rows)
    db.commit()
    return rows[0] if len(rows) == 1 else rows


def _connection(db, producer):
    return _save(
        db,
        CatalogConnection(
            producer_id=producer.id,
            kind="sheet",
            source_url="https://docs.google.com/spreadsheets/d/x",
            source_key=uuid4().hex,
            is_primary=True,
            status="active",
            consent_at=utc_now(),
        ),
    )


def _draft(db, conn, **extra):
    return _save(
        db,
        Product(
            producer_id=conn.producer_id,
            connection_id=conn.id,
            name=f"גבינה {uuid4().hex[:6]}",
            price_min=30,
            price_max=30,
            is_draft=True,
            **extra,
        ),
    )


def _one_of(db, kind):
    if kind == "business":
        return _shop(db, status="pending")
    p = _shop(db)
    if kind == "report":
        return _save(db, Report(producer_id=p.id, reason="הרעלת מזון"))
    if kind == "name":
        return _save(
            db,
            ProducerNameChangeRequest(
                producer_id=p.id, current_name=p.name, requested_name="שם חדש לגמרי"
            ),
        )
    if kind == "certificate":
        return _save(db, KashrutBadgeRequest(producer_id=p.id, badge_code="rabanut"))
    if kind == "stamp":
        return _save(
            db,
            Product(
                producer_id=p.id,
                name="ריבה",
                packaging_supervisor="בד״ץ",
                packaging_stamp_url="https://img/1.jpg",
                packaging_stamp_status="pending",
            ),
        )
    if kind == "sheet":
        return _draft(db, _connection(db, p))
    if kind == "recipe":
        return _make_recipe(db, p)
    if kind == "experience":
        host = make_user(db, email=f"h{uuid4().hex[:6]}@t.com")
        host.producer_id = p.id
        db.commit()
        return _make_experience(db, host, moderation_reason="לא ברור")
    if kind == "video":
        p.video_pending_provider, p.video_pending_id = "youtube", "dQw4w9WgXcQ"
        p.video_pending_at = NOW
    if kind == "praise":
        p.testimonial_images = [
            {
                "id": uuid4().hex,
                "url": "https://img/p.jpg",
                "status": "pending",
                "created_at": NOW.isoformat(),
            }
        ]
    if kind == "category":
        return _save(
            db,
            CategoryRequest(
                producer_id=p.id, requested_name=f"קטגוריה {uuid4().hex[:6]}"
            ),
        )
    db.commit()
    return p


# What each kind fills in, beside the fields every item has.
SHOWN = {
    "report": "report",
    "business": "new_business",
    "name": "name",
    "certificate": "certificate",
    "stamp": "stamp",
    "sheet": "sheet",
    "recipe": "content",
    "experience": "content",
    "video": "video",
    "praise": None,
    "category": "category",
}


def test_nothing_waits(client, db, admin):
    _shop(db)  # a business that is up and asked for nothing
    assert _list(client, admin) == []


@pytest.mark.parametrize("count", [1, 3])
@pytest.mark.parametrize("kind", SHOWN)
def test_every_kind_is_on_the_list(client, db, admin, kind, count):
    for _ in range(count):
        _one_of(db, kind)
    items = _list(client, admin)
    assert [i["kind"] for i in items] == [kind] * count
    parts = set(SHOWN.values()) - {None}
    assert {k for k in parts if items[0][k] is not None} == {SHOWN[kind]} - {None}
    assert items[0]["business"]["name"]
    assert items[0]["history"]["registered_at"]
    assert items[0]["waiting_since"]


def test_a_report_comes_before_an_older_photo(client, db, admin):
    for kind in reversed(SHOWN):
        _one_of(db, kind)
    kinds = [i["kind"] for i in _list(client, admin)]
    assert kinds[:2] == ["report", "business"]
    assert set(kinds[-2:]) == {"praise", "category"}
    assert sorted(kinds) == sorted(SHOWN)


def test_the_longest_wait_is_first(client, db, admin):
    late, early = _one_of(db, "recipe"), _one_of(db, "recipe")
    late.updated_at, early.updated_at = NOW, NOW - timedelta(days=3)
    db.commit()
    assert [i["id"] for i in _list(client, admin)] == [str(early.id), str(late.id)]


def test_reports_about_one_thing_are_one_item(client, db, admin):
    """Two people about one recipe: one item. The business itself, and another
    recipe of the same business: items of their own, closed apart."""
    p = _shop(db)
    first, second = _make_recipe(db, p, published=True), _make_recipe(db, p)
    people = [make_user(db, email=f"r{uuid4().hex[:6]}@t.com") for _ in range(2)]
    about = {"producer_id": p.id, "target_kind": "recipe"}
    _save(
        db,
        *(
            Report(**about, reason="הועתק", reporter_id=u.id, recipe_id=first.id)
            for u in people
        ),
        Report(**about, reason="שפה", reporter_id=people[0].id, recipe_id=second.id),
        Report(producer_id=p.id, reason="לא ענו לי"),
        Report(producer_id=p.id, reason="סגור", status="dismissed"),
    )
    items = [i for i in _list(client, admin) if i["kind"] == "report"]
    lines = {i["report"]["target_id"]: len(i["report"]["lines"]) for i in items}
    assert lines == {str(first.id): 2, str(second.id): 1, None: 1}
    # Only what a press can really take off is offered.
    offered = {i["report"]["target_id"]: i["report"]["take_down"] for i in items}
    assert offered == {str(first.id): "recipe", str(second.id): None, None: "business"}
    assert {i["history"]["rejected"] for i in items} == {1}

    done = next(i for i in items if i["report"]["target_id"] == str(first.id))
    for line in done["report"]["lines"]:
        url = f"/admin/reports/{line['id']}/dismiss"
        assert client.post(url, headers=admin).status_code == 200
    left = {i["report"]["target_id"] for i in _list(client, admin) if i["report"]}
    assert left == {str(second.id), None}


def test_reports_on_two_deleted_items_stay_apart(client, db, admin):
    p = _shop(db)
    about = {"producer_id": p.id, "target_kind": "event", "reason": "בוטל"}
    _save(
        db,
        Report(**about, target_title="יריד חורף"),
        Report(**about, target_title="יריד קיץ"),
    )
    items = _list(client, admin)
    assert len(items) == 2
    assert {i["report"]["take_down"] for i in items} == {None}


def test_the_owners_turn_is_not_on_the_list(client, db, admin):
    asked = _shop(db, status="pending")
    asked.requested_changes = "חסרה תמונה"
    p = _shop(db)
    _make_recipe(db, p, moderation_status="needs_revision")
    host = make_user(db, email=f"h{uuid4().hex[:6]}@t.com")
    _make_experience(db, host, status="changes_requested")
    _draft(db, _connection(db, p), publish_hold=HOLD_PRICE)  # she fixes the cell
    _draft(db, _connection(db, _shop(db, status="draft")))  # read with its page
    gone = _draft(db, _connection(db, _shop(db)))
    gone.owner_edited_fields = ["is_draft"]  # the owner deleted it
    db.commit()
    assert _list(client, admin) == []


def test_a_certificate_waits_for_the_rabbinates(client, db, admin):
    p = _shop(db)
    for code, at in (("mehadrin", NOW - timedelta(days=2)), ("rabanut", NOW)):
        _save(db, KashrutBadgeRequest(producer_id=p.id, badge_code=code, created_at=at))
    codes = [i["certificate"]["badge_code"] for i in _list(client, admin)]
    assert codes == ["rabanut", "mehadrin"]


def test_one_category_asked_for_twice_is_one_item(client, db, admin):
    for name in ("כבושים", " כבושים "):
        _save(db, CategoryRequest(producer_id=_shop(db).id, requested_name=name))
    (item,) = _list(client, admin)
    assert len(item["category"]["request_ids"]) == 2


def test_the_reason_is_promised_only_where_it_is_sent(client, db, admin):
    for kind in SHOWN:
        _one_of(db, kind)
    _save(db, KashrutBadgeRequest(producer_id=_shop(db).id, badge_code="olive-oil-lab"))
    emailed = {
        (i["kind"], (i["certificate"] or {}).get("badge_code"))
        for i in _list(client, admin)
        if i["reason_is_emailed"]
    }
    assert emailed == {
        ("business", None),
        ("name", None),
        ("certificate", "rabanut"),
        ("recipe", None),
        ("experience", None),
        ("video", None),
    }


def test_a_sheet_product_that_changed_since_does_not_go_up(client, db, admin):
    p = _shop(db)
    conn = _connection(db, p)
    product, other = _draft(db, conn), _draft(db, conn)
    (item,) = _list(client, admin)
    ids = [s["id"] for s in item["sheet"]]
    body = {"product_ids": ids, "seen": {s["id"]: s["seen"] for s in item["sheet"]}}
    product.price_min = 300
    db.commit()
    url = f"/admin/producers/{p.id}/product-drafts/approve"
    resp = client.post(url, json=body, headers=admin)
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "admin_item_status_changed"
    db.refresh(product)
    db.refresh(other)
    assert product.is_draft and other.is_draft

    # A sync that changed nothing she read is not a change.
    product.price_min, product.source_seen_at = 30, utc_now()
    db.commit()
    assert client.post(url, json=body, headers=admin).json() == {"approved": 2}


def test_a_new_stamp_photo_is_not_refused_with_the_old_one(client, db, admin):
    product = _one_of(db, "stamp")
    url = f"/admin/product-stamps/{product.id}/reject"
    seen = _list(client, admin)[0]["stamp"]["stamp_url"]
    product.packaging_stamp_url = "https://img/2.jpg"
    db.commit()
    resp = client.post(url, json={"stamp_url": seen}, headers=admin)
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "product_stamp_changed"
    db.refresh(product)
    assert product.packaging_stamp_status == "pending"
    # Control: the photo that is there now.
    seen = {"stamp_url": "https://img/2.jpg"}
    assert client.post(url, json=seen, headers=admin).status_code == 200


def test_only_an_admin_reads_it(client, db):
    assert client.get("/admin/approvals").status_code == 401
    owner = auth_header(make_user(db, role="producer"))
    assert client.get("/admin/approvals", headers=owner).status_code == 403


def test_a_longer_list_does_not_cost_more_queries(client, db, admin):
    from sqlalchemy import event

    def cost():
        seen = []
        engine = db.get_bind()
        event.listen(engine, "before_cursor_execute", lambda *a: seen.append(1))
        _list(client, admin)
        return len(seen)

    for kind in SHOWN:
        _one_of(db, kind)
    before = cost()
    for kind in SHOWN:
        for _ in range(3):
            _one_of(db, kind)
    assert cost() <= before + 2


def test_a_page_that_cannot_go_live_says_why(client, db, admin):
    """The list and the approval give the same answer, so she learns before
    the press what the press would refuse."""
    bare = _shop(db, status="pending")
    bare.images = []
    ready = _shop(db, status="pending", phone_verified=True)
    ready.images, ready.slug, ready.instagram = ["https://img/1.jpg"], None, None
    ready.by_arrangement, ready.name = True, "חוות הבוסתן"
    db.commit()
    shown = {i["id"]: i["new_business"] for i in _list(client, admin)}
    refused = client.post(f"/admin/producers/{bare.id}/approve", headers=admin)
    assert refused.status_code == 422
    assert shown[str(bare.id)]["blocked"] == refused.json()["detail"]

    assert shown[str(ready.id)]["blocked"] is None
    asked = client.post(f"/admin/producers/{ready.id}/approve", headers=admin)
    slug = shown[str(ready.id)]["suggested_slug"]
    assert asked.json()["detail"]["suggested"] == slug
    url = f"/admin/producers/{ready.id}/approve?slug={slug}"
    assert client.post(url, headers=admin).status_code == 200


def test_taking_a_reported_recipe_down_offers_reasons(client, db, admin):
    p = _shop(db)
    recipe = _make_recipe(db, p, published=True)
    _save(
        db,
        Report(
            producer_id=p.id, target_kind="recipe", recipe_id=recipe.id, reason="הועתק"
        ),
        Report(producer_id=p.id, reason="לא ענו לי"),
    )
    items = [i for i in _list(client, admin) if i["report"]]
    by = {i["report"]["target_kind"]: i for i in items}
    assert by["recipe"]["reason_is_emailed"] and by["recipe"]["reasons"]
    assert not by["business"]["reason_is_emailed"] and not by["business"]["reasons"]
