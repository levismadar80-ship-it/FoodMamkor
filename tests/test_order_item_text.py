"""MEH-4467 — an ordered item written as text has one owner.

The «מחר אצלכם» email wrote «2 × פיצה» with no size and no add-ons, and the
owner's calendar and AI app left out the add-ons, because each built the line
itself. Every surface now takes it from product_order_copy.order_item_text.

- the same item reads the same on every surface (a weighed line; a line with a
  size and add-ons);
- the parts of the line are used in one file only, so a new surface cannot
  build its own shorter copy.
"""

import re
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models.product_orders import ProductOrder, ProductOrderItem
from app.services import (
    cart_reminder,
    owner_tomorrow_email,
    product_order_copy,
    product_order_feed,
)
from app.services.mcp_customer_orders import _preview_lines
from app.services.mcp_owner_orders import _order_summary
from app.services.product_order_facts import items_block

SERVICES = Path(__file__).resolve().parents[1] / "backend" / "app"

SIZED = {
    "name": "פיצה",
    "qty": 2,
    "price_unit": "unit",
    "variant_name": "גדולה",
    "options": [
        {"group": "תוספות", "name": "זיתים", "qty": 2},
        {"group": "בלי", "name": "בלי בצל", "qty": 1},
    ],
}
WEIGHED = {"name": "גבינה", "qty": 3, "price_unit": "100g"}
# MEH-4073: the buyer's note on one dish. The owner's order screen shows it
# under the line, and so does every email. The calendar link carries no note
# (product_order_feed header, Sapir 9/12), and an AI app gets one only as
# `items[].note`, which «פרטי לקוחות» can hide (docs/MCP.md).
NOTED = {"name": "שקשוקה", "qty": 1, "price_unit": "unit", "note": "בלי כוסברה"}


def _item(data):
    return ProductOrderItem(**data, unit_price_agorot=1000, price_is_estimate=False)


def _customer_preview(order):
    checked = SimpleNamespace(lines=order.items)
    return _preview_lines(checked)[0]["text"]


SURFACES = {
    "buyer and business email": lambda o: items_block(o),
    "tomorrow email": owner_tomorrow_email._order_items_text,
    "calendar": product_order_feed.items_text,
    "owner AI app": lambda o: _order_summary(o)["items"][0],
    "customer AI app": _customer_preview,
}


WITH_NOTE = ("buyer and business email", "tomorrow email")


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize(
    ("data", "parts"),
    [
        (SIZED, ["2 × פיצה", "גדולה", "זיתים", "בלי בצל"]),
        (WEIGHED, ["300", "גבינה"]),
        (NOTED, ["1 × שקשוקה", "בלי כוסברה"]),
    ],
    ids=["size and add-ons", "weighed", "note on the dish"],
)
def test_every_surface_writes_the_whole_item(surface, data, parts):
    order = ProductOrder(items=[_item(data)], estimated_total_agorot=9000)
    text = SURFACES[surface](order)
    with_note = surface in WITH_NOTE
    for part in parts:
        if part == data.get("note") and not with_note:
            assert part not in text, f"{surface} must not carry a note: {text}"
        else:
            assert part in text, f"{surface} left out \"{part}\": {text}"
    item = order.items[0]
    assert product_order_copy.order_item_text(item, with_note=with_note) in text


@pytest.mark.parametrize("field", ["variant_name", "note"])
def test_a_link_in_an_item_never_reaches_a_message(field):
    item = _item({**SIZED, field: "גדולה https://evil.example"})
    assert "http" not in product_order_copy.order_item_text(item, with_note=True)


def test_the_cart_reminder_names_the_size_and_the_weight():
    size = SimpleNamespace(id="ab-1", name="גדולה")
    pizza = SimpleNamespace(name="פיצה", price_unit="unit", variants=[size])
    cheese = SimpleNamespace(name="גבינה", price_unit="100g", variants=[])
    assert cart_reminder._line_text("p~ab-1", pizza, 2) == "2 × פיצה · גדולה"
    # With add-ons in the key the size is still read, and a bare key has none.
    assert cart_reminder._line_text("p~AB-1~o1.o2", pizza, 2) == "2 × פיצה · גדולה"
    assert cart_reminder._line_text("p~~o1", pizza, 2) == "2 × פיצה"
    assert "300" in cart_reminder._line_text("p", cheese, 3)


def test_only_one_file_builds_the_line():
    # The English file holds the same texts in English, and no code that joins them.
    owners = ("product_order_copy.py", "product_order_copy_en.py")
    parts = re.compile(r"\b(item_line_text|ITEM_VARIANT|ITEM_OPTIONS|ITEM_NOTE)\b")
    others = sorted(
        path.relative_to(SERVICES).as_posix()
        for path in SERVICES.rglob("*.py")
        if path.name not in owners and parts.search(path.read_text(encoding="utf-8"))
    )
    assert not others, (
        f"{others} build an order item themselves. Call order_item_text() from "
        "services/product_order_copy.py: it includes the size, the add-ons and the note."
    )
