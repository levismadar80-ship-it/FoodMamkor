"""Owner MCP page texts and product removal (services/mcp_owner_profile.py, refs MEH-2109).

Sapir 13/12/2026: a business should be able to do everything through the
MCP. These two writes are preview, then confirm; the text save is the
dashboard's own (sanitising, AI review); the delete is the dashboard's
own (a synced product is hidden, not deleted); another business's product
is unreachable.
"""

import pytest

from app.models import Producer, Product
from app.services import approved_edit_moderation
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok


@pytest.fixture(autouse=True)
def _no_ai_review(monkeypatch):
    """The AI content check is the dashboard's, tested on its own."""
    monkeypatch.setattr(approved_edit_moderation, "check_product", lambda *a, **k: None)


def _token(client, db):
    shop = Shop(db)
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, tokens["access_token"]


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def _product(db, product_id):
    db.expire_all()
    return db.query(Product).filter(Product.id == product_id).first()


def _producer(db, shop):
    db.expire_all()
    return db.get(Producer, shop.producer.id)


def test_description_previews_then_saves_only_with_the_token(client, db):
    shop, token = _token(client, db)
    args = {"description": "מאפייה שכונתית, לחם מחמצת כל בוקר"}
    preview = _ok(_call(client, token, "update_business_profile", args))
    assert preview["after"] == args
    assert _producer(db, shop).description != args["description"]
    assert "preview" in _error(
        _call(client, token, "update_business_profile", {**args, "confirm": True})
    )
    _ok(_confirm(client, token, "update_business_profile", args))
    assert _producer(db, shop).description == args["description"]


def test_the_preview_shows_the_text_as_it_will_be_stored(client, db):
    _, token = _token(client, db)
    preview = _ok(
        _call(
            client,
            token,
            "update_business_profile",
            {"short_description": "<b>לחם</b> מחמצת <script>x()</script>"},
        )
    )
    shown = preview["after"]["short_description"]
    assert "<" not in shown and "לחם" in shown


def test_clear_removes_the_owner_text(client, db):
    shop, token = _token(client, db)
    shop.producer.owner_bio = "אופה מגיל 12"
    db.commit()
    _ok(_confirm(client, token, "update_business_profile", {"clear": ["owner_bio"]}))
    assert _producer(db, shop).owner_bio is None


def test_the_name_address_and_photos_cannot_be_written(client, db):
    shop, token = _token(client, db)
    for field in ("name", "address", "logo_url"):
        assert field in _error(
            _call(client, token, "update_business_profile", {field: "x"})
        )


def test_contact_details_change_after_confirm(client, db):
    shop, token = _token(client, db)
    args = {
        "phone": "0541112233",
        "instagram": "@sde_hazahav",
        "primary_contact_method": "phone",
    }
    _ok(_confirm(client, token, "update_business_profile", args))
    saved = _producer(db, shop)
    assert saved.phone == "0541112233"
    assert saved.instagram == "sde_hazahav"
    assert saved.primary_contact_method == "phone"


def test_a_bad_phone_is_refused_at_the_preview(client, db):
    shop, token = _token(client, db)
    before = _producer(db, shop).phone
    assert _error(_call(client, token, "update_business_profile", {"phone": "12"}))
    assert _producer(db, shop).phone == before


def test_the_website_can_be_cleared_but_the_phone_cannot(client, db):
    shop, token = _token(client, db)
    shop.producer.website = "https://example.com"
    db.commit()
    _ok(_confirm(client, token, "update_business_profile", {"clear": ["website"]}))
    assert _producer(db, shop).website is None
    assert "phone" in _error(
        _call(client, token, "update_business_profile", {"clear": ["phone"]})
    )


def test_a_text_token_dies_when_the_page_changed(client, db):
    shop, token = _token(client, db)
    args = {"description": "טקסט חדש לגמרי לעמוד"}
    preview = _ok(_call(client, token, "update_business_profile", args))
    shop.producer.description = "שונה בלוח הבקרה בינתיים"
    db.commit()
    assert "does not match" in _error(
        _call(
            client,
            token,
            "update_business_profile",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert _producer(db, shop).description == "שונה בלוח הבקרה בינתיים"


def test_delete_product_previews_then_removes_it(client, db):
    shop, token = _token(client, db)
    bread_id = shop.bread.id
    args = {"product_id": str(bread_id)}
    preview = _ok(_call(client, token, "delete_product", args))
    assert preview["before"]["product"]["name"] == "חלה"
    assert preview["after"] == {"product": None}
    assert _product(db, bread_id) is not None
    done = _ok(_confirm(client, token, "delete_product", args))
    assert done["removed"] is True and done["hidden_only"] is False
    assert _product(db, bread_id) is None


def test_a_delete_token_cannot_remove_another_product(client, db):
    shop, token = _token(client, db)
    preview = _ok(
        _call(client, token, "delete_product", {"product_id": str(shop.bread.id)})
    )
    _error(
        _call(
            client,
            token,
            "delete_product",
            {
                "product_id": str(shop.cheese.id),
                "confirm": True,
                "confirm_token": preview["confirm_token"],
            },
        )
    )
    db.expire_all()
    assert _product(db, shop.cheese.id) is not None


def test_another_business_product_cannot_be_deleted(client, db):
    _, token = _token(client, db)
    other = Shop(db)
    db.commit()
    assert "No product" in _error(
        _call(client, token, "delete_product", {"product_id": str(other.bread.id)})
    )
    db.expire_all()
    assert _product(db, other.bread.id) is not None


def test_profile_writes_need_the_write_scope(client, db):
    shop, token = _token(client, db)
    from app.models.oauth import OAuthGrant

    grant = db.query(OAuthGrant).filter_by(user_id=shop.owner.id).one()
    grant.scope = "business:read"
    db.commit()
    assert "business:write" in _error(
        _call(client, token, "delete_product", {"product_id": str(shop.bread.id)})
    )
    out = _ok(_call(client, token, "get_my_profile", {}))
    assert set(out) == {
        "description",
        "short_description",
        "owner_bio",
        "phone",
        "secondary_phone",
        "secondary_phone_label",
        "primary_contact_method",
        "contact_email",
        "instagram",
        "website",
        "facebook",
        "tiktok",
        "dashboard_url",
    }
