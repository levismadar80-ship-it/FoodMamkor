"""Admin MCP chunk 3b-1 (MEH-2109, 11/12/2026): the sections of a DRAFT page
beyond its details — order settings, a product, an event, the preview link.

What is held here, by behaviour:
- each tool's preview saves nothing; its confirm applies exactly the preview;
- the order settings reach the page (order hours, payment, delivery fee,
  opening hours, delivery cities) and a list argument replaces the list;
- a draft product carries no diet, allergen or ingredient marks (hers), and
  those are refused as arguments;
- a draft event fires no alert, and gets the outside link as its sign-up when
  one is given, else no sign-up (never the site's paid form by default);
- the preview link opens the draft read-only and is a 14-day link;
- a page that is not an ownerless draft is refused by every tool;
- a confirm after the draft moved (another product, another edit) is refused;
- a business that already has a link to the draft is warned about;
- every applied write leaves one audit row naming its row, and queues nothing.
"""

from __future__ import annotations

import json
from datetime import timedelta

import pytest

from app.models import DeliveryArea, Event, Product
from app.models.admin_ops import AdminAuditLog
from app.models.share_links import ShareLink
from app.services import mcp_admin_draft_sections as sections
from app.services import mcp_admin_writes
from app.services.mcp_directory import ToolInputError
from app.utils.clock import israel_today, utc_now
from tests.conftest import make_producer, make_user
from tests.test_admin_mcp import _call, admin_on  # noqa: F401
from tests import test_admin_mcp_writes as _writes

# The 3a suite's fixtures: an admin connection with both scopes, and the
# audit rows written into the test's own database.
conn = _writes.conn
_audit_in_test_session = _writes._audit_in_test_session

ORDER = "admin_update_draft_order_settings"
PRODUCT = "admin_add_draft_product"
EVENT = "admin_add_draft_event"
LINK = "admin_create_draft_preview_link"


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


def _delivering_draft(db, name="טיוטה"):
    draft = _draft(db, name=name)
    draft.offers_delivery = True
    db.commit()
    return draft


def _future(days=10):
    return (israel_today() + timedelta(days=days)).isoformat()


# --- order settings ---------------------------------------------------------------


def test_order_settings_preview_saves_nothing_and_confirm_saves(client, db, conn):
    draft = _delivering_draft(db)
    args = {
        "business_id": str(draft.id),
        "order_window": {"sunday": [{"open": "09:00", "close": "17:00"}]},
        "payment": {"methods": ["bit", "cash"]},
        "delivery_fee_ils": 30,
        "opening_hours": "א-ה 09:00-17:00",
        "delivery_cities": ["חיפה", "קריית ביאליק"],
    }
    preview = _preview(client, conn["token"], ORDER, args)
    db.refresh(draft)
    assert draft.delivery_fee is None and draft.opening_hours is None
    assert db.query(DeliveryArea).filter_by(producer_id=draft.id).count() == 0
    assert preview["before"]["delivery_cities"] == []
    out = _ok(_confirm(client, conn["token"], ORDER, args, preview))
    assert out["applied"] is True
    db.refresh(draft)
    assert draft.delivery_fee == 30
    assert draft.opening_hours == "א-ה 09:00-17:00"
    assert draft.status == "draft"
    cities = {c for (c,) in db.query(DeliveryArea.city).filter_by(producer_id=draft.id)}
    assert cities == {"חיפה", "קריית ביאליק"}
    assert out["after"]["delivery_cities"] == sorted(cities)
    assert out["after"]["payment"]["methods"] == ["bit", "cash"]


def test_delivery_cities_replace_the_list(client, db, conn):
    draft = _delivering_draft(db)
    base = {"business_id": str(draft.id)}
    _apply(client, conn["token"], ORDER, {**base, "delivery_cities": ["חיפה", "עכו"]})
    _apply(client, conn["token"], ORDER, {**base, "delivery_cities": ["נהריה"]})
    cities = [c for (c,) in db.query(DeliveryArea.city).filter_by(producer_id=draft.id)]
    assert cities == ["נהריה"]


def test_the_previewed_city_list_is_the_saved_list(client, db, conn):
    draft = _delivering_draft(db)
    args = {
        "business_id": str(draft.id),
        "delivery_cities": [" חיפה ", "", "חיפה", "עכו"],
    }
    preview = _preview(client, conn["token"], ORDER, args)
    assert preview["will_apply"]["delivery_cities"] == ["חיפה", "עכו"]
    _ok(_confirm(client, conn["token"], ORDER, args, preview))
    cities = sorted(
        c for (c,) in db.query(DeliveryArea.city).filter_by(producer_id=draft.id)
    )
    assert cities == ["חיפה", "עכו"]


def test_cities_on_a_nationwide_draft_are_refused(client, db, conn):
    draft = _delivering_draft(db)
    draft.delivery_nationwide = True
    db.commit()
    args = {"business_id": str(draft.id), "delivery_cities": ["חיפה"]}
    assert "nationwide" in _err(_call(client, conn["token"], ORDER, args))
    assert db.query(DeliveryArea).filter_by(producer_id=draft.id).count() == 0


def test_cities_on_a_draft_without_delivery_are_refused(client, db, conn):
    draft = _draft(db)
    args = {"business_id": str(draft.id), "delivery_cities": ["חיפה"]}
    assert "offers_delivery" in _err(_call(client, conn["token"], ORDER, args))


@pytest.mark.parametrize("tool", ["ORDER", "PRODUCT", "LINK"])
def test_an_organizer_draft_has_no_business_sections(client, db, conn, tool):
    draft = _draft(db)
    draft.kind = "organizer"
    db.commit()
    name = {"ORDER": ORDER, "PRODUCT": PRODUCT, "LINK": LINK}[tool]
    text = _err(_call(client, conn["token"], name, _args_for(db, name, draft)))
    assert "Only a business page" in text


def test_the_page_argument_check_holds_without_the_schema(db, conn):
    """The JSON schema refuses an unknown field first; the handler's own check
    is the second wall, for a call that reaches it directly."""

    class Session:
        def has_scope(self, _scope):
            return True

    class Ctx:
        def __init__(self):
            self.db = db
            self.session = Session()

    draft = _draft(db)
    with pytest.raises(ToolInputError, match="Unknown argument.*status"):
        sections.admin_update_draft_order_settings(
            Ctx(), {"business_id": str(draft.id), "status": "approved"}
        )
    db.refresh(draft)
    assert draft.status == "draft"


def test_order_settings_need_a_field(client, db, conn):
    draft = _draft(db)
    text = _err(_call(client, conn["token"], ORDER, {"business_id": str(draft.id)}))
    assert "Nothing to change" in text


@pytest.mark.parametrize("field", ["status", "kosher", "name", "description"])
def test_order_settings_take_no_other_field(client, db, conn, field):
    draft = _draft(db)
    text = _err(
        _call(client, conn["token"], ORDER, {"business_id": str(draft.id), field: "x"})
    )
    assert f"'{field}' was unexpected" in text


def test_order_settings_confirm_after_another_edit_is_refused(client, db, conn):
    draft = _draft(db)
    args = {"business_id": str(draft.id), "delivery_fee_ils": 25}
    preview = _preview(client, conn["token"], ORDER, args)
    draft.contact_name = "שם אחר"
    db.commit()
    _err(_confirm(client, conn["token"], ORDER, args, preview))
    db.refresh(draft)
    assert draft.delivery_fee is None


# --- products ---------------------------------------------------------------------


def test_a_product_is_added_without_her_marks(client, db, conn):
    draft = _draft(db)
    args = {
        "business_id": str(draft.id),
        "name": "לחם שאור",
        "description": "קמח מלא",
        "price_min_ils": 32,
        "price_unit": "unit",
    }
    preview = _preview(client, conn["token"], PRODUCT, args)
    assert preview["before"]["products"] == 0
    assert preview["after"]["products"] == 1
    assert db.query(Product).filter_by(producer_id=draft.id).count() == 0
    out = _ok(_confirm(client, conn["token"], PRODUCT, args, preview))
    product = db.query(Product).filter_by(producer_id=draft.id).one()
    assert out["product"]["id"] == str(product.id)
    assert product.name == "לחם שאור"
    assert not product.allergens
    assert not product.ingredients


@pytest.mark.parametrize(
    "field,value",
    [
        ("allergens", ["gluten"]),
        ("ingredients", "קמח"),
        ("is_vegan", True),
        ("storage_info", "במקרר"),
        ("image_url", "https://example.com/a.jpg"),
    ],
)
def test_her_product_marks_are_not_arguments(client, db, conn, field, value):
    draft = _draft(db)
    text = _err(
        _call(
            client,
            conn["token"],
            PRODUCT,
            {"business_id": str(draft.id), "name": "לחם", field: value},
        )
    )
    assert f"'{field}' was unexpected" in text


def test_a_product_needs_a_name(client, db, conn):
    draft = _draft(db)
    text = _err(_call(client, conn["token"], PRODUCT, {"business_id": str(draft.id)}))
    assert "name" in text


def test_a_product_confirm_after_another_product_is_refused(client, db, conn):
    """The product count is bound: a product added between the preview and
    the confirm (here by a second preview's confirm) refuses the first."""
    draft = _draft(db)
    first = {"business_id": str(draft.id), "name": "א"}
    preview = _preview(client, conn["token"], PRODUCT, first)
    _apply(client, conn["token"], PRODUCT, {"business_id": str(draft.id), "name": "ב"})
    _err(_confirm(client, conn["token"], PRODUCT, first, preview))
    assert [p.name for p in db.query(Product).filter_by(producer_id=draft.id)] == ["ב"]


# --- events -----------------------------------------------------------------------


def _event_args(draft, **extra):
    return {
        "business_id": str(draft.id),
        "title": "סדנת לחם",
        "event_date": _future(),
        "city": "חיפה",
        "category": "טעימות",
        **extra,
    }


def test_an_event_is_added_and_fires_no_alert(client, db, conn, monkeypatch):
    queued: list = []
    monkeypatch.setattr(
        mcp_admin_writes, "_run_after_commit", lambda tasks: queued.extend(tasks.tasks)
    )
    draft = _draft(db)
    args = _event_args(draft)
    preview = _preview(client, conn["token"], EVENT, args)
    assert db.query(Event).filter_by(producer_id=draft.id).count() == 0
    assert preview["will_apply"]["registration_method"] == "none"
    out = _ok(_confirm(client, conn["token"], EVENT, args, preview))
    event = db.query(Event).filter_by(producer_id=draft.id).one()
    assert out["event"]["id"] == str(event.id)
    assert event.title == "סדנת לחם"
    assert event.registration_method == "none"
    assert queued == []


def test_an_event_with_a_link_signs_up_there(client, db, conn):
    draft = _draft(db)
    args = _event_args(draft, registration_url="https://example.com/r", price=120)
    _apply(client, conn["token"], EVENT, args)
    event = db.query(Event).filter_by(producer_id=draft.id).one()
    assert event.registration_method == "external_url"
    assert event.price == 120


def test_an_event_in_the_past_is_refused_at_preview(client, db, conn):
    draft = _draft(db)
    args = _event_args(
        draft, event_date=(israel_today() - timedelta(days=2)).isoformat()
    )
    _err(_call(client, conn["token"], EVENT, args))
    assert db.query(Event).filter_by(producer_id=draft.id).count() == 0


def test_the_sites_own_sign_up_form_is_refused(client, db, conn):
    draft = _draft(db)
    args = _event_args(draft, registration_method="site_form", price=50)
    _err(_call(client, conn["token"], EVENT, args))
    assert "site_form" not in sections._METHODS
    with pytest.raises(ToolInputError):
        sections._event_data({**args, "registration_method": "site_form"})
    assert db.query(Event).filter_by(producer_id=draft.id).count() == 0


def test_a_price_with_price_on_request_is_refused(client, db, conn):
    draft = _draft(db)
    args = _event_args(draft, price=50, price_on_request=True)
    assert "price_on_request" in _err(_call(client, conn["token"], EVENT, args))


def test_a_whatsapp_sign_up_needs_a_mobile_at_preview(client, db, conn):
    draft = _draft(db)
    draft.phone = None
    db.commit()
    args = _event_args(draft, registration_method="whatsapp")
    _err(_call(client, conn["token"], EVENT, args))
    assert db.query(Event).filter_by(producer_id=draft.id).count() == 0


def test_an_event_category_must_be_known(client, db, conn):
    draft = _draft(db)
    text = _err(_call(client, conn["token"], EVENT, _event_args(draft, category="x")))
    assert "category" in text


# --- preview link -----------------------------------------------------------------


def test_the_preview_link_opens_the_draft(client, db, conn):
    draft = _draft(db, name="טיוטה לתצוגה")
    args = {"business_id": str(draft.id)}
    preview = _preview(client, conn["token"], LINK, args)
    assert db.query(ShareLink).filter_by(producer_id=draft.id).count() == 0
    out = _ok(_confirm(client, conn["token"], LINK, args, preview))
    assert "/v/" in out["preview_url"]
    code = out["preview_url"].rsplit("/v/", 1)[1]
    link = db.query(ShareLink).filter_by(producer_id=draft.id).one()
    assert link.scope == "draft_preview"
    assert link.expires_at - utc_now() > timedelta(days=13)
    page = client.get(f"/producer-preview/{code}")
    assert page.status_code == 200
    assert page.json()["name"] == "טיוטה לתצוגה"


# --- every tool -------------------------------------------------------------------


def _args_for(db, tool, draft):
    return {
        ORDER: {"business_id": str(draft.id), "delivery_fee_ils": 20},
        PRODUCT: {"business_id": str(draft.id), "name": "ריבה"},
        EVENT: _event_args(draft),
        LINK: {"business_id": str(draft.id)},
    }[tool]


# The tools of chunk 3b-1; the edit, remove and pictures tools of 16/12 have
# the same checks in tests/test_admin_mcp_draft_edits.py.
ALL = sorted([ORDER, PRODUCT, EVENT, LINK])


@pytest.mark.parametrize("tool", ALL)
@pytest.mark.parametrize("status", ["approved", "pending", "rejected", "inactive"])
def test_a_page_that_is_not_a_draft_is_refused(client, db, conn, tool, status):
    page = make_producer(db, status=status, name="עסק")
    text = _err(_call(client, conn["token"], tool, _args_for(db, tool, page)))
    assert "Only a draft page" in text


@pytest.mark.parametrize("tool", ALL)
def test_a_draft_with_an_owner_is_refused(client, db, conn, tool):
    draft = _draft(db)
    owner = make_user(db, role="producer", email=f"owner-{tool}@example.com")
    owner.producer_id = draft.id
    db.commit()
    text = _err(_call(client, conn["token"], tool, _args_for(db, tool, draft)))
    assert "belongs to a business owner" in text


@pytest.mark.parametrize("tool", ALL)
def test_a_draft_published_between_preview_and_confirm_is_refused(
    client, db, conn, tool
):
    draft = _draft(db)
    args = _args_for(db, tool, draft)
    preview = _preview(client, conn["token"], tool, args)
    draft.status = "approved"
    db.commit()
    text = _err(_confirm(client, conn["token"], tool, args, preview))
    assert "Only a draft page" in text
    assert db.query(Product).filter_by(producer_id=draft.id).count() == 0
    assert db.query(Event).filter_by(producer_id=draft.id).count() == 0
    assert db.query(ShareLink).filter_by(producer_id=draft.id).count() == 0


@pytest.mark.parametrize("tool", [ORDER, EVENT])
def test_a_draft_claimed_between_preview_and_confirm_is_refused(client, db, conn, tool):
    draft = _draft(db)
    args = _args_for(db, tool, draft)
    preview = _preview(client, conn["token"], tool, args)
    owner = make_user(db, role="producer", email=f"claim-{tool}@example.com")
    owner.producer_id = draft.id
    db.commit()
    assert "belongs to a business owner" in _err(
        _confirm(client, conn["token"], tool, args, preview)
    )
    assert db.query(Event).filter_by(producer_id=draft.id).count() == 0


def test_a_preview_link_token_cannot_mint_after_another_link(client, db, conn):
    """The bound state counts the live links, so a token whose spent mark was
    lost still cannot mint a second link once one exists."""
    draft = _draft(db)
    args = {"business_id": str(draft.id)}
    preview = _preview(client, conn["token"], LINK, args)
    from app.services.share_links import mint_share_code

    mint_share_code(
        db, producer_id=draft.id, scope="draft_preview", ttl_days=14, created_by=None
    )
    db.commit()
    _err(_confirm(client, conn["token"], LINK, args, preview))
    assert db.query(ShareLink).filter_by(producer_id=draft.id).count() == 1


@pytest.mark.parametrize("tool", [ORDER, PRODUCT, EVENT])
def test_a_draft_the_business_has_a_link_to_warns(client, db, conn, tool):
    draft = _draft(db)
    args = _args_for(db, tool, draft)
    assert "warning" not in _preview(client, conn["token"], tool, args)
    db.add(
        ShareLink(
            producer_id=draft.id,
            scope="draft_preview",
            code_hash="y" * 64,
            expires_at=utc_now() + timedelta(days=3),
        )
    )
    db.commit()
    assert (
        "will see this change" in _preview(client, conn["token"], tool, args)["warning"]
    )


@pytest.mark.parametrize("tool", ALL)
def test_a_read_only_connection_cannot_write(client, db, conn, tool):
    from app.models.oauth import OAuthGrant

    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == conn["user"].id).one()
    grant.scope = "admin:read"
    db.commit()
    draft = _draft(db)
    text = _err(_call(client, conn["token"], tool, _args_for(db, tool, draft)))
    assert "admin:write" in text


@pytest.mark.parametrize("tool", ALL)
def test_every_applied_write_leaves_one_audit_row_and_sends_nothing(
    client, db, conn, monkeypatch, tool
):
    queued: list = []
    monkeypatch.setattr(
        mcp_admin_writes, "_run_after_commit", lambda tasks: queued.extend(tasks.tasks)
    )
    draft = _draft(db)
    out = _apply(client, conn["token"], tool, _args_for(db, tool, draft))
    target = (out.get("product") or out.get("event") or {}).get("id") or str(draft.id)
    rows = (
        db.query(AdminAuditLog)
        .filter(AdminAuditLog.action.like("MCP %"))
        .order_by(AdminAuditLog.created_at)
        .all()
    )
    assert [(r.action, r.target_id) for r in rows] == [(f"MCP {tool}", target)]
    assert rows[0].actor_id == conn["user"].id
    assert queued == []


@pytest.mark.parametrize("tool", ALL)
def test_a_token_applies_once(client, db, conn, tool):
    draft = _draft(db)
    args = _args_for(db, tool, draft)
    preview = _preview(client, conn["token"], tool, args)
    _ok(_confirm(client, conn["token"], tool, args, preview))
    _err(_confirm(client, conn["token"], tool, args, preview))
