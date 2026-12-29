"""Admin MCP chunk 3b-2 (MEH-2109): edit or remove a product or event of a
DRAFT page, and set its logo and gallery from links.

Held here, by behaviour:
- each tool's preview saves nothing; its confirm applies exactly the preview;
- a product of another business, or one edited after the preview, is refused;
- an event in the past or in an unknown category is refused;
- the image tool stores each link once, only on the confirm, and a store that
  fails leaves the page's pictures untouched and says why;
- every tool refuses a page that is not a draft and a draft that has an owner.
"""

from __future__ import annotations

import json
from datetime import timedelta

import pytest
from fastapi import HTTPException

from app.models import Event, Product
from app.models.admin_ops import AdminAuditLog
from app.services import mcp_admin_draft_sections as sections
from app.services import mcp_admin_writes
from app.utils.clock import israel_today
from tests.conftest import make_producer, make_user
from tests.test_admin_mcp import _call, admin_on  # noqa: F401
from tests import test_admin_mcp_writes as _writes

conn = _writes.conn
_audit_in_test_session = _writes._audit_in_test_session

PRODUCT = "admin_add_draft_product"
EVENT = "admin_add_draft_event"
UPDATE_PRODUCT = "admin_update_draft_product"
REMOVE_PRODUCT = "admin_remove_draft_product"
UPDATE_EVENT = "admin_update_draft_event"
REMOVE_EVENT = "admin_remove_draft_event"
IMAGES = "admin_set_draft_images"
TOOLS = [UPDATE_PRODUCT, REMOVE_PRODUCT, UPDATE_EVENT, REMOVE_EVENT, IMAGES]


def _ok(result):
    assert not result.get("isError"), result
    return json.loads(result["content"][0]["text"])


def _err(result):
    assert result.get("isError") is True, result
    return result["content"][0]["text"]


def _preview(client, token, name, args):
    out = _ok(_call(client, token, name, args))
    assert out["preview"] is True and out["applied"] is False
    return out


def _confirm(client, token, name, args, preview):
    return _call(
        client,
        token,
        name,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def _apply(client, token, name, args):
    return _ok(_confirm(client, token, name, args, _preview(client, token, name, args)))


def _draft(db, name="טיוטה"):
    return make_producer(db, status="draft", name=name)


def _future(days=10):
    return (israel_today() + timedelta(days=days)).isoformat()


def _product(client, db, conn, draft, name="לחם שאור", **extra):
    out = _apply(
        client,
        conn["token"],
        PRODUCT,
        {"business_id": str(draft.id), "name": name, "price_min_ils": 30, **extra},
    )
    return db.query(Product).filter_by(id=out["product"]["id"]).one()


def _event(client, db, conn, draft, **extra):
    out = _apply(
        client,
        conn["token"],
        EVENT,
        {
            "business_id": str(draft.id),
            "title": "סדנת לחם",
            "event_date": _future(),
            "city": "חיפה",
            "category": "טעימות",
            **extra,
        },
    )
    return db.query(Event).filter_by(id=out["event"]["id"]).one()


# --- update a product -------------------------------------------------------------


def test_update_product_preview_saves_nothing_and_confirm_saves(client, db, conn):
    draft = _draft(db)
    product = _product(client, db, conn, draft)
    args = {
        "business_id": str(draft.id),
        "product_id": str(product.id),
        "name": "לחם מלא",
        "price_min_ils": 45,
    }
    preview = _preview(client, conn["token"], UPDATE_PRODUCT, args)
    db.refresh(product)
    assert product.name == "לחם שאור"
    out = _ok(_confirm(client, conn["token"], UPDATE_PRODUCT, args, preview))
    assert out["applied"] is True
    db.refresh(product)
    assert product.name == "לחם מלא"
    assert product.price_min == 45


def test_update_product_of_another_business_is_refused(client, db, conn):
    mine = _draft(db)
    other = _draft(db, name="אחרת")
    theirs = _product(client, db, conn, other)
    args = {
        "business_id": str(mine.id),
        "product_id": str(theirs.id),
        "name": "חטוף",
    }
    _err(_call(client, conn["token"], UPDATE_PRODUCT, args))
    db.refresh(theirs)
    assert theirs.name == "לחם שאור"


def test_update_product_edited_after_preview_is_refused(client, db, conn):
    draft = _draft(db)
    product = _product(client, db, conn, draft)
    args = {
        "business_id": str(draft.id),
        "product_id": str(product.id),
        "name": "לחם מלא",
    }
    preview = _preview(client, conn["token"], UPDATE_PRODUCT, args)
    product.description = "נערך בינתיים"
    db.commit()
    _err(_confirm(client, conn["token"], UPDATE_PRODUCT, args, preview))
    db.refresh(product)
    assert product.name == "לחם שאור"


# --- remove a product -------------------------------------------------------------


def test_remove_product_preview_keeps_the_row_and_confirm_deletes(client, db, conn):
    draft = _draft(db)
    product = _product(client, db, conn, draft)
    pid = product.id
    args = {"business_id": str(draft.id), "product_id": str(pid)}
    preview = _preview(client, conn["token"], REMOVE_PRODUCT, args)
    assert db.query(Product).filter_by(id=pid).count() == 1
    out = _ok(_confirm(client, conn["token"], REMOVE_PRODUCT, args, preview))
    assert out["removed_product_id"] == str(pid)
    db.expire_all()
    assert db.query(Product).filter_by(id=pid).count() == 0
    rows = (
        db.query(AdminAuditLog)
        .filter(AdminAuditLog.action == "MCP admin_remove_draft_product")
        .all()
    )
    assert [r.target_id for r in rows] == [str(pid)]


# --- update an event --------------------------------------------------------------


def test_update_event_confirm_changes_title_and_city(client, db, conn):
    draft = _draft(db)
    event = _event(client, db, conn, draft)
    args = {
        "business_id": str(draft.id),
        "event_id": str(event.id),
        "title": "סדנת פיתות",
        "city": "עכו",
    }
    preview = _preview(client, conn["token"], UPDATE_EVENT, args)
    db.refresh(event)
    assert event.title == "סדנת לחם" and event.city == "חיפה"
    _ok(_confirm(client, conn["token"], UPDATE_EVENT, args, preview))
    db.refresh(event)
    assert (event.title, event.city) == ("סדנת פיתות", "עכו")


def test_update_event_to_a_past_date_is_refused(client, db, conn):
    draft = _draft(db)
    event = _event(client, db, conn, draft)
    args = {
        "business_id": str(draft.id),
        "event_id": str(event.id),
        "event_date": (israel_today() - timedelta(days=3)).isoformat(),
    }
    _err(_call(client, conn["token"], UPDATE_EVENT, args))
    db.refresh(event)
    assert event.event_date.isoformat() == _future()


def test_update_event_to_an_unknown_category_is_refused(client, db, conn):
    draft = _draft(db)
    event = _event(client, db, conn, draft)
    args = {
        "business_id": str(draft.id),
        "event_id": str(event.id),
        "category": "לא קיימת",
    }
    _err(_call(client, conn["token"], UPDATE_EVENT, args))
    db.refresh(event)
    assert event.category == "טעימות"


# --- remove an event --------------------------------------------------------------


def test_remove_event_confirm_deletes_the_row(client, db, conn):
    draft = _draft(db)
    event = _event(client, db, conn, draft)
    eid = event.id
    args = {"business_id": str(draft.id), "event_id": str(eid)}
    preview = _preview(client, conn["token"], REMOVE_EVENT, args)
    assert db.query(Event).filter_by(id=eid).count() == 1
    out = _ok(_confirm(client, conn["token"], REMOVE_EVENT, args, preview))
    assert out["removed_event_id"] == str(eid)
    db.expire_all()
    assert db.query(Event).filter_by(id=eid).count() == 0


# --- logo and gallery by link -----------------------------------------------------


@pytest.fixture
def store(monkeypatch):
    """A fake image store: each call returns its own link and is recorded."""
    calls: list[str] = []

    def fake(url, user):
        # Named by the link, not by the order: the copies run side by side.
        calls.append(url)
        n = int(url.rsplit("/p", 1)[1].removesuffix(".jpg")) + 1
        return f"https://res.cloudinary.com/demo/image/upload/x/{n}.jpg"

    destroyed: list[str] = []
    monkeypatch.setattr(sections, "_store_remote_image", fake)
    monkeypatch.setattr(
        "app.cloudinary_utils.destroy_image",
        lambda url, *a, **k: destroyed.append(url),
    )
    return {"calls": calls, "destroyed": destroyed}


def _pic(n):
    return f"https://cdn.example.com/p{n}.jpg"


def _stored(n):
    return f"https://res.cloudinary.com/demo/image/upload/old/{n}.jpg"


def test_set_images_preview_stores_nothing_and_confirm_stores_each_once(
    client, db, conn, store
):
    draft = _draft(db)
    draft.images = [_stored(1)]
    db.commit()
    args = {
        "business_id": str(draft.id),
        "logo_url": _pic(0),
        "add_image_urls": [_pic(1), _pic(2)],
    }
    preview = _preview(client, conn["token"], IMAGES, args)
    assert store["calls"] == []
    db.refresh(draft)
    assert draft.logo_url is None and draft.images == [_stored(1)]
    out = _ok(_confirm(client, conn["token"], IMAGES, args, preview))
    assert sorted(store["calls"]) == [_pic(0), _pic(1), _pic(2)]
    db.refresh(draft)
    assert draft.logo_url == "https://res.cloudinary.com/demo/image/upload/x/1.jpg"
    assert draft.images == [
        _stored(1),
        "https://res.cloudinary.com/demo/image/upload/x/2.jpg",
        "https://res.cloudinary.com/demo/image/upload/x/3.jpg",
    ]
    assert out["images"] == draft.images


def test_set_images_removes_a_picture_of_the_page(client, db, conn, store):
    draft = _draft(db)
    draft.images = [_stored(1), _stored(2)]
    db.commit()
    _apply(
        client,
        conn["token"],
        IMAGES,
        {"business_id": str(draft.id), "remove_image_urls": [_stored(1)]},
    )
    db.refresh(draft)
    assert draft.images == [_stored(2)]
    assert store["calls"] == []
    # the removed picture is deleted from storage, the kept one is not
    assert store["destroyed"] == [_stored(1)]


def test_set_images_removing_a_link_not_on_the_page_is_refused(client, db, conn, store):
    draft = _draft(db)
    draft.images = [_stored(1)]
    db.commit()
    args = {"business_id": str(draft.id), "remove_image_urls": [_stored(9)]}
    _err(_call(client, conn["token"], IMAGES, args))
    db.refresh(draft)
    assert draft.images == [_stored(1)]


def test_set_images_http_link_is_refused(client, db, conn, store):
    draft = _draft(db)
    args = {"business_id": str(draft.id), "add_image_urls": ["http://x.com/a.jpg"]}
    assert "https" in _err(_call(client, conn["token"], IMAGES, args))
    assert store["calls"] == []


def test_set_images_over_the_page_cap_is_refused(client, db, conn, store):
    draft = _draft(db)
    draft.images = [_stored(n) for n in range(19)]
    db.commit()
    args = {"business_id": str(draft.id), "add_image_urls": [_pic(1), _pic(2)]}
    _err(_call(client, conn["token"], IMAGES, args))
    db.refresh(draft)
    assert len(draft.images) == 19
    assert store["calls"] == []


def test_set_images_a_failing_store_leaves_the_pictures_and_says_why(
    client, db, conn, store, monkeypatch
):
    draft = _draft(db)
    draft.images = [_stored(1)]
    db.commit()

    def boom(url, user):
        raise HTTPException(422, "Could not copy the image: not a picture")

    monkeypatch.setattr(sections, "_store_remote_image", boom)
    args = {"business_id": str(draft.id), "add_image_urls": [_pic(1)]}
    preview = _preview(client, conn["token"], IMAGES, args)
    text = _err(_confirm(client, conn["token"], IMAGES, args, preview))
    assert "Could not copy the image" in text
    db.refresh(draft)
    assert draft.images == [_stored(1)]
    assert draft.logo_url is None


def test_a_save_refused_midway_destroys_the_copies_already_made(
    client, db, conn, store, monkeypatch
):
    """The first link is copied, the second is refused: the first copy is
    deleted from storage and the page keeps what it had."""
    draft = _draft(db)
    draft.images = [_stored(1)]
    db.commit()
    made: list[str] = []

    def first_then_refuse(url, user):
        if url == _pic(2):
            raise HTTPException(422, "Could not copy the image: not a picture")
        made.append("https://res.cloudinary.com/demo/image/upload/x/first.jpg")
        return made[0]

    monkeypatch.setattr(sections, "_store_remote_image", first_then_refuse)
    args = {"business_id": str(draft.id), "add_image_urls": [_pic(1), _pic(2)]}
    preview = _preview(client, conn["token"], IMAGES, args)
    text = _err(_confirm(client, conn["token"], IMAGES, args, preview))
    assert "Could not copy the image" in text
    assert store["destroyed"] == made and len(made) == 1
    db.refresh(draft)
    assert draft.images == [_stored(1)]


def test_a_save_failing_after_its_commit_keeps_the_copies_the_page_holds(
    client, db, conn, store, monkeypatch
):
    """admin_update_producer_row commits, then fails in what it does after:
    the page now holds the copies, so they are not deleted."""
    draft = _draft(db)
    draft.images = [_stored(1)]
    db.commit()

    def boom(*a, **k):
        raise HTTPException(422, "late failure after the commit")

    monkeypatch.setattr("app.services.admin_producer_writes.attach_badge_fields", boom)
    args = {
        "business_id": str(draft.id),
        "logo_url": _pic(0),
        "add_image_urls": [_pic(1)],
    }
    preview = _preview(client, conn["token"], IMAGES, args)
    _err(_confirm(client, conn["token"], IMAGES, args, preview))
    db.expire_all()
    db.refresh(draft)
    assert draft.logo_url == "https://res.cloudinary.com/demo/image/upload/x/1.jpg"
    assert draft.images == [
        _stored(1),
        "https://res.cloudinary.com/demo/image/upload/x/2.jpg",
    ]
    assert store["destroyed"] == []


def test_removing_a_product_destroys_its_photo(client, db, conn, store):
    draft = _draft(db)
    product = Product(producer_id=draft.id, name="ריבה", image_url=_stored(7))
    db.add(product)
    db.commit()
    _apply(
        client,
        conn["token"],
        REMOVE_PRODUCT,
        {"business_id": str(draft.id), "product_id": str(product.id)},
    )
    assert store["destroyed"] == [_stored(7)]


def test_destructive_hints_are_set_on_the_tools_that_delete():
    hints = {
        t["name"]: t["annotations"]["destructiveHint"] for t in sections.SECTION_TOOLS
    }
    for name in (REMOVE_PRODUCT, REMOVE_EVENT, IMAGES):
        assert hints[name] is True, name
    for name in (UPDATE_PRODUCT, UPDATE_EVENT):
        assert hints[name] is False, name


def test_a_store_that_raises_gives_a_fixed_message_without_its_text(monkeypatch):
    monkeypatch.setattr(sections.settings, "cloudinary_cloud_name", "demo")

    def boom(source, user):
        raise RuntimeError("secret-api-key-detail-9431")

    monkeypatch.setattr(sections, "store_in_own_folder", boom)
    with pytest.raises(HTTPException) as caught:
        sections._store_remote_image(_pic(1), object())
    assert caught.value.status_code == 422
    assert "Could not copy the image" in caught.value.detail
    assert "secret-api-key-detail-9431" not in caught.value.detail


# --- every tool -------------------------------------------------------------------


def _args_for(client, db, conn, tool, page):
    """Arguments that would be valid on a draft; the page is the one under test."""
    base = {"business_id": str(page.id)}
    if tool in (UPDATE_PRODUCT, REMOVE_PRODUCT):
        product = Product(producer_id=page.id, name="ריבה")
        db.add(product)
        db.commit()
        extra = {"name": "אחר"} if tool == UPDATE_PRODUCT else {}
        return {**base, "product_id": str(product.id), **extra}
    if tool in (UPDATE_EVENT, REMOVE_EVENT):
        event = Event(
            producer_id=page.id,
            title="אירוע",
            event_date=israel_today() + timedelta(days=5),
            city="חיפה",
            category="טעימות",
        )
        db.add(event)
        db.commit()
        extra = {"title": "אחר"} if tool == UPDATE_EVENT else {}
        return {**base, "event_id": str(event.id), **extra}
    return {**base, "add_image_urls": [_pic(1)]}


@pytest.mark.usefixtures("store")
@pytest.mark.parametrize("tool", TOOLS)
@pytest.mark.parametrize("status", ["approved", "pending"])
def test_a_page_that_is_not_a_draft_is_refused(client, db, conn, tool, status):
    page = make_producer(db, status=status, name="עסק")
    args = _args_for(client, db, conn, tool, page)
    assert "Only a draft page" in _err(_call(client, conn["token"], tool, args))


@pytest.mark.parametrize("tool", TOOLS)
def test_a_draft_with_an_owner_is_refused(client, db, conn, store, tool):
    draft = _draft(db)
    args = _args_for(client, db, conn, tool, draft)
    owner = make_user(db, role="producer", email=f"owner-{tool}@example.com")
    owner.producer_id = draft.id
    db.commit()
    text = _err(_call(client, conn["token"], tool, args))
    assert "belongs to a business owner" in text


# --- the generic checks, on every tool here ---------------------------------------
# The same four checks tests/test_admin_mcp_draft_sections.py runs on the tools of
# chunk 3b-1.


def _case_args(db, tool, draft):
    """Valid arguments for the tool on this draft; its product or event exists."""
    base = {"business_id": str(draft.id)}
    if tool in (UPDATE_PRODUCT, REMOVE_PRODUCT):
        product = Product(producer_id=draft.id, name="ריבה")
        db.add(product)
        db.commit()
        extra = {"name": "אחר"} if tool == UPDATE_PRODUCT else {}
        return {**base, "product_id": str(product.id), **extra}
    if tool in (UPDATE_EVENT, REMOVE_EVENT):
        event = Event(
            producer_id=draft.id,
            title="אירוע",
            event_date=israel_today() + timedelta(days=5),
            city="חיפה",
            category="טעימות",
        )
        db.add(event)
        db.commit()
        extra = {"title": "אחר"} if tool == UPDATE_EVENT else {}
        return {**base, "event_id": str(event.id), **extra}
    return {**base, "logo_url": _pic(0)}


def _state(db, tool, draft, args):
    """What the tool could change, as a value that compares equal when untouched."""
    db.expire_all()
    if tool in (UPDATE_PRODUCT, REMOVE_PRODUCT):
        row = db.query(Product).filter_by(id=args["product_id"]).first()
        return None if row is None else (row.name, row.price_min)
    if tool in (UPDATE_EVENT, REMOVE_EVENT):
        row = db.query(Event).filter_by(id=args["event_id"]).first()
        return None if row is None else (row.title, row.city, row.event_date)
    page = db.query(type(draft)).filter_by(id=draft.id).one()
    return (page.logo_url, list(page.images or []))


def _target(tool, args, draft):
    if tool in (UPDATE_PRODUCT, REMOVE_PRODUCT):
        return args["product_id"]
    if tool in (UPDATE_EVENT, REMOVE_EVENT):
        return args["event_id"]
    return str(draft.id)


@pytest.mark.parametrize("tool", TOOLS)
def test_a_read_only_connection_cannot_write(client, db, conn, store, tool):
    from app.models.oauth import OAuthGrant

    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == conn["user"].id).one()
    grant.scope = "admin:read"
    db.commit()
    draft = _draft(db)
    args = _case_args(db, tool, draft)
    before = _state(db, tool, draft, args)
    assert "admin:write" in _err(_call(client, conn["token"], tool, args))
    assert _state(db, tool, draft, args) == before
    assert store["calls"] == []


@pytest.mark.usefixtures("store")
@pytest.mark.parametrize("tool", TOOLS)
def test_every_applied_write_leaves_one_audit_row_and_sends_nothing(
    client, db, conn, monkeypatch, tool
):
    queued: list = []
    monkeypatch.setattr(
        mcp_admin_writes, "_run_after_commit", lambda tasks: queued.extend(tasks.tasks)
    )
    draft = _draft(db)
    args = _case_args(db, tool, draft)
    before = _state(db, tool, draft, args)
    _apply(client, conn["token"], tool, args)
    assert _state(db, tool, draft, args) != before
    rows = (
        db.query(AdminAuditLog)
        .filter(AdminAuditLog.action.like("MCP %"))
        .order_by(AdminAuditLog.created_at)
        .all()
    )
    assert [(r.action, r.target_id) for r in rows] == [
        (f"MCP {tool}", _target(tool, args, draft))
    ]
    assert rows[0].actor_id == conn["user"].id
    assert queued == []


@pytest.mark.parametrize("tool", TOOLS)
def test_a_token_applies_once(client, db, conn, store, tool):
    draft = _draft(db)
    args = _case_args(db, tool, draft)
    preview = _preview(client, conn["token"], tool, args)
    _ok(_confirm(client, conn["token"], tool, args, preview))
    after = _state(db, tool, draft, args)
    audit = db.query(AdminAuditLog).filter(AdminAuditLog.action.like("MCP %")).count()
    calls = list(store["calls"])
    _err(_confirm(client, conn["token"], tool, args, preview))
    assert _state(db, tool, draft, args) == after
    assert (
        db.query(AdminAuditLog).filter(AdminAuditLog.action.like("MCP %")).count()
        == audit
    )
    assert store["calls"] == calls


@pytest.mark.parametrize("tool", TOOLS)
def test_a_draft_published_between_preview_and_confirm_is_refused(
    client, db, conn, store, tool
):
    draft = _draft(db)
    args = _case_args(db, tool, draft)
    before = _state(db, tool, draft, args)
    preview = _preview(client, conn["token"], tool, args)
    draft.status = "approved"
    db.commit()
    text = _err(_confirm(client, conn["token"], tool, args, preview))
    assert "Only a draft page" in text
    assert _state(db, tool, draft, args) == before
    assert store["calls"] == []
    assert store["destroyed"] == []
    assert (
        db.query(AdminAuditLog).filter(AdminAuditLog.action.like("MCP %")).count() == 0
    )
