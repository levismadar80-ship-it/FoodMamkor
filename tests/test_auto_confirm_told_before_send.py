"""A buyer is told before she sends whether the business confirms by itself.

The public order menu and the AI ordering menu (get_order_menu) carry the same
answer the create path acts on (`auto_confirms`), so the order sheet cannot
promise an automatic confirmation the order would not get, or hide one it would.
"""

import pytest

from app.routers import product_order_offer as offer_module
from app.services import mcp_orders
from tests.test_meh2109_mcp_orders import NOW, _ok, _shop, flag_on  # noqa: F401


def _set(db, producer, **fields):
    from app.models.product_orders import ProducerOrderSettings

    row = db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).one()
    for key, value in fields.items():
        setattr(row, key, value)
    db.commit()


@pytest.mark.parametrize(
    ("fields", "expected"),
    [
        ({"auto_confirm": True, "auto_confirm_slot_cap": 3}, True),
        ({"auto_confirm": False, "auto_confirm_slot_cap": 3}, False),
        # A day order waits for the business to agree an hour (MEH-4012).
        ({"auto_confirm": True, "auto_confirm_slot_cap": 3, "time_mode": "day"}, False),
    ],
    ids=["auto-with-cap", "by-hand", "day-mode"],
)
def test_menu_and_mcp_say_who_confirms(client, db, flag_on, monkeypatch, fields, expected):  # noqa: F811
    monkeypatch.setattr(offer_module, "utc_now", lambda: NOW)
    producer, _ = _shop(db)
    _set(db, producer, **fields)

    resp = client.get(f"/producers/{producer.id}/order-menu")
    assert resp.status_code == 200, resp.text
    assert resp.json()["auto_confirm"] is expected

    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    assert menu["auto_confirm"] is expected
    wanted = mcp_orders._APPROVAL_AUTO if expected else mcp_orders._APPROVAL_BY_HAND
    assert menu["approval"] == wanted
