"""
Module:   test_meh4022_admin_business_number
Purpose:  The admin's on-behalf panel may save the business number the owner
          gave on the phone, but only when none is saved: an empty number can
          be filled and the switch goes on in the same save; a saved number is
          never changed from here; a bad number is refused before any write.
Touches:  producer_order_settings / admin_audit_log rows through the real route.
Related:  backend/app/routers/admin_order_on_behalf.py put_orders_on_behalf,
          tests/test_meh4022_admin_orders_on_behalf.py (helpers reused).
History:  MEH-4022 follow-up (14/12: 5 of 34 live businesses took site orders).

Behaviour only (testing.md MEH-3531).
"""

from test_meh4022_admin_orders_on_behalf import (
    SUN_TO_THU,
    _admin,
    _put,
    _shop,
    flag_on,  # noqa: F401 — a fixture, used by name
)

from app.models.admin_ops import AdminAuditLog
from app.models.product_orders import ProducerOrderSettings


def _row(db, producer):
    db.expire_all()
    return (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .one_or_none()
    )


def test_a_given_number_fills_an_empty_one_and_turns_on(client, db, flag_on):  # noqa: F811 — the fixture imported above
    producer = _shop(db, business_id=None)
    resp = _put(
        client,
        producer,
        _admin(db),
        business_id_number="51-234567-9",
        week={"windows": SUN_TO_THU},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["enabled"] is True
    assert resp.json()["has_business_id_number"] is True
    row = _row(db, producer)
    assert row.business_id_number == "512345679"
    assert row.enabled is True


def test_an_eight_digit_number_gets_its_leading_zero(client, db, flag_on):  # noqa: F811 — the fixture imported above
    producer = _shop(db, business_id=None)
    resp = _put(client, producer, _admin(db), business_id_number="12345674")
    assert resp.status_code == 200, resp.text
    assert _row(db, producer).business_id_number == "012345674"


def test_a_saved_number_is_never_changed(client, db, flag_on):  # noqa: F811 — the fixture imported above
    producer = _shop(db, business_id="512345679")
    resp = _put(client, producer, _admin(db), business_id_number="987654321")
    assert resp.status_code == 200, resp.text
    assert _row(db, producer).business_id_number == "512345679"


def test_a_bad_number_is_422_and_writes_nothing(client, db, flag_on):  # noqa: F811 — the fixture imported above
    producer = _shop(db, business_id=None)
    resp = _put(client, producer, _admin(db), business_id_number="12-34")
    assert resp.status_code == 422
    assert _row(db, producer) is None


def test_a_number_with_a_typing_mistake_is_422_and_writes_nothing(client, db, flag_on):  # noqa: F811 — the fixture imported above
    producer = _shop(db, business_id=None)
    resp = _put(client, producer, _admin(db), business_id_number="512345678")
    assert resp.status_code == 422
    assert "טעות בהקלדה" in resp.text
    assert _row(db, producer) is None


def test_a_blank_number_still_needs_one(client, db, flag_on):  # noqa: F811 — the fixture imported above
    producer = _shop(db, business_id=None)
    resp = _put(client, producer, _admin(db), business_id_number="  ")
    assert resp.status_code == 409
    assert _row(db, producer) is None


def test_the_audit_row_says_the_number_was_set(client, db, flag_on):  # noqa: F811 — the fixture imported above
    producer = _shop(db, business_id=None)
    _put(client, producer, _admin(db), business_id_number="512345679")
    rows = [
        r
        for r in db.query(AdminAuditLog).all()
        if r.action.startswith("PUT /admin/producers/{producer_id}/orders-on-behalf")
    ]
    assert len(rows) == 1
    assert rows[0].details["after"]["business_id_set"] is True
    # MEH-3306: codes and bools only, never the number itself.
    assert "512345679" not in str(rows[0].details)
