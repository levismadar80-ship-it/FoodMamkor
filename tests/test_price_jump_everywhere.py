"""MEH-4821 (Sapir 01/01/2027): a price a digit off is asked about wherever one
is written.

The site's forms ask on the screen (frontend/__tests__/PriceJumpAsk.test.jsx and
MenuImportWhatsapp.test.jsx). Here: the owner's AI app, which gets the question
in its preview, and the list of every door a price comes in by, read from the
code, so a new door fails until somebody says who asks there.
"""

# ruff: noqa: F811 — fixtures reused from another test file are injected by name.

import re
from pathlib import Path

import pytest

from app.limits import PRICE_JUMP_TIMES
from app.services.price_jump import NOTE, far
from test_owner_mcp_discounts import SET, _call, _deal, _ok, _sale, _steps, owner  # noqa: F401

ROOT = Path(__file__).resolve().parents[1] / "backend/app"
WRITES = re.compile(
    r"apply_product_update\(|apply_owner_update\(|update_owner_product\(|replace_variants\("
    r"|product_sale\.(?:set|open|start)\w*\(|product_multi_buy\.set_\w+\("
    r"|\.price_agorot\s*=[^=]|_set\(product, \"price"
)
FORM = "the product's form asks"
ASKED = {
    "routers/producer_me.py": FORM,
    "routers/product_variants.py": "the form of the sizes asks",
    "routers/product_sale.py": "the three discount forms ask",
    "routers/admin_product_organize.py": "the admin's price button asks",
    "routers/menu_import.py": "the review of the menu asks",
    "services/owner_page_writes.py": "the owner function the others call",
    "services/mcp_admin_draft_sections.py": "a draft page: nobody buys from it",
    "services/owner_products.py": "the owner function the others call",
    "services/product_bulk_price.py": "her panel lists every old and new price",
    "services/catalog_ingest.py": "no person: a far move waits (PRICE_MOVE_LIMIT)",
    "services/mcp_owner_page_writes.py": "the preview asks",
    "services/mcp_owner_discounts.py": "the preview asks",
    "services/mcp_owner_product_setup.py": "the preview asks",
}


def test_every_door_a_price_comes_in_by_says_who_asks():
    doors = {
        str(path.relative_to(ROOT))
        for folder in ("routers", "services")
        for path in (ROOT / folder).rglob("*.py")
        if WRITES.search(path.read_text(encoding="utf-8"))
    }
    assert doors - set(ASKED) == set(), "a new door: does it ask about a far price?"
    assert set(ASKED) - doors == set(), "no longer writes a price: remove it"


@pytest.mark.parametrize(
    "before, after, is_far",
    [(80, 8, True), (30, 90, True), (30, 89, False), ("80", "8", True)]
    + [(None, 8, False), (0, 8, False), (80, None, False)],
)
def test_the_same_limit_as_the_site(before, after, is_far):
    assert far(before, after) is is_far
    assert PRICE_JUMP_TIMES == 3


FAR, NEAR = True, False


@pytest.mark.parametrize(
    "make, asks",
    [
        (lambda shop: _sale(shop, price_ils=2.2), FAR),
        (lambda shop: _sale(shop), NEAR),
        (lambda shop: _deal(shop, price_ils=7.5), FAR),
        (lambda shop: _deal(shop), NEAR),
        (lambda shop: _steps(shop, (3, 5), (6, 90)), FAR),
        (lambda shop: _steps(shop, (3, 5), (6, 10)), NEAR),
    ],
    ids=["sale far", "sale", "set far", "set", "percent far", "percent"],
)
def test_a_discount_set_by_an_ai_app(client, owner, make, asks):
    shop, token = owner
    preview = _ok(_call(client, token, SET, make(shop)))
    assert (NOTE in preview.get("note", "")) is asks


@pytest.mark.parametrize("price, asks", [(3, FAR), (300, FAR), (33, NEAR)])
def test_a_price_and_a_size_set_by_an_ai_app(client, owner, price, asks):
    shop, token = owner
    product = {"product_id": str(shop.bread.id)}
    plain = {**product, "price_min_ils": price}
    preview = _ok(_call(client, token, "update_product", plain))
    assert (NOTE in preview.get("note", "")) is asks
    size = {"name": "גדולה", "price_ils": 30}
    sizes = {**product, "sizes": [size]}
    made = _ok(_call(client, token, "set_product_sizes", sizes))
    assert "note" not in made, "a new size has no price of today"
    confirm = {"confirm": True, "confirm_token": made["confirm_token"]}
    done = _ok(_call(client, token, "set_product_sizes", {**sizes, **confirm}))
    sizes["sizes"] = [{**size, "size_id": done["sizes"][0]["size_id"]}]
    sizes["sizes"][0]["price_ils"] = price
    preview = _ok(_call(client, token, "set_product_sizes", sizes))
    assert (NOTE in preview.get("note", "")) is asks
