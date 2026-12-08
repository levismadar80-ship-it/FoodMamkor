"""Owner MCP page tools (services/mcp_owner_page.py, refs MEH-2109).

An AI app the owner connected reads HER page details and products, and only
hers: drafts of the admin import and another business's products stay out.
"""

from datetime import date

from app.models import Product
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok


def _token(client, db):
    shop = Shop(db)
    _, tokens = _connect(client, shop.owner)
    return shop, tokens["access_token"]


def test_get_my_page_returns_hours_payment_and_delivery(client, db):
    shop, token = _token(client, db)
    p = shop.producer
    p.opening_hours = "א-ה 8:00-14:00"
    p.order_window = {"sunday": [{"open": "09:00", "close": "13:00"}]}
    p.special_hours = {"2026-12-14": {"ranges": [], "note": "חנוכה"}}
    p.payment_info = {"methods": ["bit", "cash"], "timing": "on_pickup", "note": None}
    p.offers_delivery = True
    p.delivery_fee = 20
    p.free_delivery_above = 200
    p.availability_state = "vacation"
    p.vacation_until = date(2026, 12, 20)
    db.commit()
    body = _ok(_call(client, token, "get_my_page"))
    assert body["opening_hours"] == "א-ה 8:00-14:00"
    assert body["order_window"] == {"sunday": [{"open": "09:00", "close": "13:00"}]}
    assert body["special_hours"] == [
        {"date": "2026-12-14", "ranges": [], "note": "חנוכה"}
    ]
    assert body["payment"]["methods"] == ["bit", "cash"]
    assert body["delivery_fee_ils"] == 20
    assert body["free_delivery_above_ils"] == 200
    assert body["availability_state"] == "vacation"
    assert body["vacation_until"] == "2026-12-20"


def test_get_my_page_reads_a_legacy_single_range_day(client, db):
    shop, token = _token(client, db)
    shop.producer.order_window = {"friday": {"open": "07:00", "close": "12:00"}}
    db.commit()
    body = _ok(_call(client, token, "get_my_page"))
    assert body["order_window"] == {"friday": [{"open": "07:00", "close": "12:00"}]}


def test_get_my_page_refuses_arguments(client, db):
    _, token = _token(client, db)
    # The input schema refuses it first; the handler would too.
    assert "producer_id" in _error(
        _call(client, token, "get_my_page", {"producer_id": 1})
    )


def test_list_my_products_shows_hers_without_drafts_or_another_business(client, db):
    shop, token = _token(client, db)
    db.add(Product(producer_id=shop.producer.id, name="טיוטה", is_draft=True))
    other = Shop(db)
    db.commit()
    body = _ok(_call(client, token, "list_my_products", {"limit": 50}))
    names = {p["name"] for p in body["products"]}
    assert "טיוטה" not in names
    own = {
        p.name
        for p in db.query(Product).filter_by(producer_id=shop.producer.id, is_draft=False)
    }
    assert names == own
    assert body["total"] == len(own)
    theirs = {p.name for p in db.query(Product).filter_by(producer_id=other.producer.id)}
    ids = {p["id"] for p in body["products"]}
    assert not ids & {
        str(p.id) for p in db.query(Product).filter_by(producer_id=other.producer.id)
    }
    assert theirs  # the other business really has products to leak


def test_list_my_products_pages(client, db):
    shop, token = _token(client, db)
    total = db.query(Product).filter_by(producer_id=shop.producer.id).count()
    assert total >= 2
    first = _ok(_call(client, token, "list_my_products", {"limit": 1}))
    assert first["shown"] == 1 and first["next_offset"] == 1
    rest = _ok(
        _call(client, token, "list_my_products", {"limit": 50, "offset": 1})
    )
    assert rest["shown"] == total - 1
    assert rest["next_offset"] is None


def test_list_my_products_gives_price_and_allergens(client, db):
    shop, token = _token(client, db)
    shop.cheese.allergens = ["milk"]
    shop.cheese.storage_info = "במקרר עד שבוע"
    db.commit()
    body = _ok(_call(client, token, "list_my_products", {"limit": 50}))
    cheese = next(p for p in body["products"] if p["id"] == str(shop.cheese.id))
    assert cheese["price_min_ils"] == "110"
    assert cheese["price_max_ils"] == "130"
    assert cheese["price_unit"] == "kg"
    assert cheese["allergens"] == ["milk"]
    assert cheese["storage_info"] == "במקרר עד שבוע"


def test_list_my_products_refuses_a_bad_limit(client, db):
    _, token = _token(client, db)
    assert "limit" in _error(_call(client, token, "list_my_products", {"limit": 0}))
