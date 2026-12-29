"""
Module:   test_admin_mcp_truthful_preview
Purpose:  A preview of the admin MCP shows what the confirm will really save:
          a value the save drops or changes is shown and said, a value the
          save refuses is refused at the preview, and pictures that take too
          long are never added twice.
Touches:  the test database; Cloudinary is faked.
Related:  backend/app/services/mcp_confirm_token.py · mcp_admin_writes.py ·
          mcp_admin_draft_sections.py · tests/test_admin_mcp_draft_edits.py.
History:  Refs MEH-4467 (27/12/2026).
"""

from __future__ import annotations

import time

import pytest
from app.models import Event, Producer, Product
from app.models.admin_ops import OutreachLead
from app.models.retired_slug import RetiredSlug
from app.services import mcp_admin_draft_sections as sections

from tests import test_admin_mcp_draft_edits as edits
from tests.conftest import make_producer
from tests.test_admin_mcp import _call, admin_on  # noqa: F401

conn = edits.conn
store = edits.store
_audit_in_test_session = edits._audit_in_test_session
_apply, _confirm, _draft = edits._apply, edits._confirm, edits._draft
_err, _preview, _pic = edits._err, edits._preview, edits._pic

LEAD = "admin_update_lead"
DRAFT = "admin_update_draft_business"
CREATE = "admin_create_draft_business"


def _lead(db, **extra):
    lead = OutreachLead(
        name="ליד", status="new", source="manual", website="https://a.example", **extra
    )
    db.add(lead)
    db.commit()
    return lead


# --- a lead -----------------------------------------------------------------


def test_a_website_that_is_not_one_does_not_erase_the_stored_one(client, db, conn):
    lead = _lead(db)
    args = {"lead_id": str(lead.id), "website": "אין אתר כרגע", "city": "חיפה"}
    assert "website" in _err(_call(client, conn["token"], LEAD, args))
    db.refresh(lead)
    assert lead.website == "https://a.example" and lead.city is None


def test_a_lead_preview_shows_the_cleaned_value(client, db, conn):
    lead = _lead(db)
    args = {"lead_id": str(lead.id), "website": "b.example.com"}
    preview = _preview(client, conn["token"], LEAD, args)
    assert preview["after"] == {"website": "https://b.example.com"}
    assert "website" in preview["warning"]
    _confirm(client, conn["token"], LEAD, args, preview)
    db.refresh(lead)
    assert lead.website == preview["after"]["website"]


def test_an_empty_value_still_clears_the_field(client, db, conn):
    lead = _lead(db)
    args = {"lead_id": str(lead.id), "website": ""}
    assert _preview(client, conn["token"], LEAD, args)["after"] == {"website": None}
    _apply(client, conn["token"], LEAD, args)
    db.refresh(lead)
    assert lead.website is None


# --- a draft page ------------------------------------------------------------


@pytest.mark.parametrize("slug", ["admin", "מאפייה"])
def test_an_address_the_save_refuses_is_refused_at_the_preview(client, db, conn, slug):
    draft = _draft(db)
    before = draft.slug
    edit = {"business_id": str(draft.id), "slug": slug}
    assert _err(_call(client, conn["token"], DRAFT, edit))
    new = {"name": "עסק חדש לגמרי", "slug": slug}
    assert _err(_call(client, conn["token"], CREATE, new))
    db.expire_all()
    assert [p.slug for p in db.query(Producer).all()] == [before]


def test_a_taken_address_shows_the_one_that_will_be_saved(client, db, conn):
    make_producer(db, name="אחר").slug = "taken-name"
    db.commit()
    draft = _draft(db)
    args = {"business_id": str(draft.id), "slug": "taken-name"}
    preview = _preview(client, conn["token"], DRAFT, args)
    assert preview["after"]["slug"] != "taken-name"
    assert "slug" in preview["warning"]
    _confirm(client, conn["token"], DRAFT, args, preview)
    db.refresh(draft)
    assert draft.slug == preview["after"]["slug"]


def test_previews_leave_nothing_behind(client, db, conn):
    draft = _draft(db)
    draft.slug = "old-name"
    db.commit()
    businesses = db.query(Producer).count()
    _preview(
        client, conn["token"], DRAFT, {"business_id": str(draft.id), "slug": "new-name"}
    )
    _preview(client, conn["token"], CREATE, {"name": "עסק חדש לגמרי", "city": "חיפה"})
    db.expire_all()
    assert db.query(Producer).count() == businesses
    assert db.get(Producer, draft.id).slug == "old-name"
    assert db.query(RetiredSlug).filter_by(slug="old-name").count() == 0


# --- a product ---------------------------------------------------------------


def test_a_top_price_under_the_stored_one_is_refused_at_the_preview(client, db, conn):
    draft = _draft(db)
    product = Product(producer_id=draft.id, name="לחם", price_min=30, price_max=50)
    db.add(product)
    db.commit()
    args = {
        "business_id": str(draft.id),
        "product_id": str(product.id),
        "price_max_ils": 20,
    }
    _err(_call(client, conn["token"], edits.UPDATE_PRODUCT, args))
    db.refresh(product)
    assert product.price_max == 50


# --- an event ----------------------------------------------------------------


def _event_args(draft, **extra):
    return {
        "business_id": str(draft.id),
        "title": "סדנת לחם",
        "event_date": edits._future(),
        "city": "חיפה",
        "category": "טעימות",
        **extra,
    }


def test_a_cap_without_a_sign_up_is_said_to_be_dropped(client, db, conn):
    args = _event_args(_draft(db), max_participants=12)
    preview = _preview(client, conn["token"], edits.EVENT, args)
    assert preview["after"]["max_participants"] is None
    assert "max_participants" in preview["warning"] and "'none'" in preview["warning"]
    out = edits._ok(_confirm(client, conn["token"], edits.EVENT, args, preview))
    assert out["event"]["max_participants"] is None
    assert db.get(Event, out["event"]["id"]).max_participants is None


def test_a_cap_with_a_sign_up_is_kept_and_nothing_is_said(client, db, conn):
    args = _event_args(
        _draft(db), max_participants=12, registration_url="https://example.com/r"
    )
    preview = _preview(client, conn["token"], edits.EVENT, args)
    assert preview["after"]["max_participants"] == 12
    assert "warning" not in preview


def test_turning_the_sign_up_off_shows_the_cap_and_link_that_go(client, db, conn):
    draft = _draft(db)
    event = edits._event(
        client,
        db,
        conn,
        draft,
        max_participants=12,
        registration_url="https://example.com/r",
    )
    args = {
        "business_id": str(draft.id),
        "event_id": str(event.id),
        "registration_method": "none",
    }
    preview = _preview(client, conn["token"], edits.UPDATE_EVENT, args)
    assert preview["before"]["max_participants"] == 12
    assert preview["after"] == {
        "registration_method": "none",
        "max_participants": None,
        "registration_url": None,
    }
    db.refresh(event)
    assert event.max_participants == 12


# --- pictures ----------------------------------------------------------------


def test_pictures_are_copied_side_by_side(client, db, conn, store, monkeypatch):
    fake = sections._store_remote_image

    def slow(url, user):
        time.sleep(0.4)
        return fake(url, user)

    monkeypatch.setattr(sections, "_store_remote_image", slow)
    monkeypatch.setattr(sections, "PICTURES_WITHIN_S", 1.5)
    draft = _draft(db)
    links = [_pic(n) for n in range(1, 6)]  # one by one: 2 seconds
    _apply(
        client,
        conn["token"],
        edits.IMAGES,
        {"business_id": str(draft.id), "add_image_urls": links},
    )
    db.refresh(draft)
    # In the order the links were given, whichever copy ended first.
    assert [u.rsplit("/", 1)[1] for u in draft.images] == [
        f"{n}.jpg" for n in range(2, 7)
    ]


def test_pictures_that_take_too_long_save_nothing(client, db, conn, store, monkeypatch):
    fake = sections._store_remote_image

    def one_slow(url, user):
        if url == _pic(2):
            time.sleep(0.6)
        return fake(url, user)

    monkeypatch.setattr(sections, "_store_remote_image", one_slow)
    monkeypatch.setattr(sections, "PICTURES_WITHIN_S", 0.2)
    draft = _draft(db)
    args = {"business_id": str(draft.id), "add_image_urls": [_pic(1), _pic(2)]}
    preview = _preview(client, conn["token"], edits.IMAGES, args)
    text = _err(_confirm(client, conn["token"], edits.IMAGES, args, preview))
    assert "nothing was saved" in text
    db.refresh(draft)
    assert not draft.images
    deadline = time.monotonic() + 5
    while len(store["destroyed"]) < 2 and time.monotonic() < deadline:
        time.sleep(0.05)
    # The quick copy and the late one: no picture is left without a page.
    assert sorted(u.rsplit("/", 1)[1] for u in store["destroyed"]) == ["2.jpg", "3.jpg"]


def test_adding_the_same_link_again_warns(client, db, conn, store):
    draft = _draft(db)
    args = {"business_id": str(draft.id), "add_image_urls": [_pic(1)]}
    first = _preview(client, conn["token"], edits.IMAGES, args)
    assert "warning" not in first
    _confirm(client, conn["token"], edits.IMAGES, args, first)
    again = _preview(client, conn["token"], edits.IMAGES, args)
    assert _pic(1) in again["warning"]
    other = _preview(
        client,
        conn["token"],
        edits.IMAGES,
        {"business_id": str(_draft(db, "אחרת").id), "add_image_urls": [_pic(1)]},
    )
    assert "warning" not in other
