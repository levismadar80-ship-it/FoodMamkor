"""MEH-4038 — a business's private notes: one on an order, one on a customer.

PUT /producers/me/product-orders/{id}/owner-note (owner or order staff) and
PUT /producers/me/product-orders/customers/note (owner only). The buyer never
sees either: not on her status page, not in «ההזמנות שלי», not in a message.

Discrimination: add owner_note to the shared `_common` view → the buyer-view
case goes red; drop the producer filter on the customer lookup → the
other-business case goes red; skip the empty-note delete → the delete case goes
red; drop the notes delete from release_buyer_orders → the privacy case goes
red; drop the note lookup in list_customers → the list case goes red.
"""

import pytest

from app.limits import CAPS, OWNED_TABLE_CAPS
from app.models.product_order_notes import ProducerCustomerNote
from app.models.product_orders import (
    PRODUCT_ORDER_NOTICE_CHANNELS,
    PRODUCT_ORDER_NOTICE_KINDS,
    ProductOrder,
)
from app.services import product_order_outbox as outbox
from app.services.product_order_actions import NOT_FOUND_DETAIL
from app.services.product_order_create import status_token_for, token_hash
from app.services.product_order_privacy import release_buyer_orders
from app.services.product_order_views import buyer_view
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    PHONE_STORED,
    Shop,
    flag_on,
    stored_order,
)
from tests.conftest import auth_header, make_user
from tests.test_meh3296_order_notifications import Wire, owe_now
from tests.test_producer_staff import _staff, mails  # noqa: F401 — fixture

ORDERS = "/producers/me/product-orders"
CUSTOMER_NOTE = f"{ORDERS}/customers/note"
SECRET = "אלרגיה לאגוזים, לקוחה קבועה"


def _order_note(client, shop, order, note, headers=None):
    return client.put(
        f"{ORDERS}/{order.id}/owner-note",
        json={"note": note},
        headers=headers or shop.headers,
    )


def _customer_note(client, shop, note, phone=PHONE_STORED, headers=None):
    return client.put(
        CUSTOMER_NOTE,
        json={"phone": phone, "note": note},
        headers=headers or shop.headers,
    )


# --- two people edit one note (`seen`, services/edit_conflict.py) ----------------


def _put(client, shop, url, seen, note, **extra):
    return client.put(
        url, json={**extra, "note": note, "seen": {"note": seen}}, headers=shop.headers
    )


@pytest.mark.parametrize("kind", ["order", "customer"])
def test_a_note_changed_meanwhile_is_not_overwritten(client, db, flag_on, kind):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    url, extra = (
        (f"{ORDERS}/{order.id}/owner-note", {})
        if kind == "order"
        else (CUSTOMER_NOTE, {"phone": PHONE_STORED})
    )

    def stored():
        db.expire_all()
        if kind == "order":
            return db.get(ProductOrder, order.id).owner_note
        return db.query(ProducerCustomerNote).one().note

    assert _put(client, shop, url, None, "אלרגיה לאגוזים", **extra).status_code == 200

    # Opened while it was still empty, by somebody else: refused, with a reason.
    late = _put(client, shop, url, None, "לארוז בנפרד", **extra)
    assert late.status_code == 409
    assert late.json()["detail"]["code"] == "edit_conflict"
    assert stored() == "אלרגיה לאגוזים"

    # Saved as it was opened: the newer note stays.
    assert _put(client, shop, url, "ישנה", "ישנה", **extra).status_code == 200
    assert stored() == "אלרגיה לאגוזים"

    # Opened with what is there now: saved.
    now = "אלרגיה לאגוזים, לארוז בנפרד"
    assert _put(client, shop, url, "אלרגיה לאגוזים", now, **extra).status_code == 200
    assert stored() == now


# --- the order note -------------------------------------------------------------


def test_the_owner_writes_and_clears_an_order_note(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    res = _order_note(client, shop, order, f"  {SECRET}  ")
    assert res.status_code == 200, res.text
    assert res.json()["owner_note"] == SECRET  # stripped
    assert res.headers["cache-control"] == "no-store"
    listed = client.get(ORDERS, headers=shop.headers).json()["orders"]
    assert [o["owner_note"] for o in listed] == [SECRET]
    res = _order_note(client, shop, order, "   ")
    assert res.status_code == 200 and res.json()["owner_note"] is None
    db.expire_all()
    assert db.get(ProductOrder, order.id).owner_note is None


def test_order_staff_can_note_an_order(client, db, flag_on, mails):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    person = _staff(client, db, shop, mails)
    res = _order_note(client, shop, order, SECRET, headers=auth_header(person))
    assert res.status_code == 200, res.text
    assert res.json()["owner_note"] == SECRET


def test_another_business_cannot_note_or_read_the_order(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    order = stored_order(db, shop, "confirmed", owner_note=SECRET)
    res = _order_note(client, other, order, "שלי עכשיו")
    assert res.status_code == 404
    assert res.json()["detail"] == NOT_FOUND_DETAIL
    assert SECRET not in res.text
    db.expire_all()
    assert db.get(ProductOrder, order.id).owner_note == SECRET
    assert client.get(ORDERS, headers=other.headers).json()["orders"] == []


def test_a_501_character_order_note_is_refused(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop)
    assert _order_note(client, shop, order, "א" * 501).status_code == 422
    assert _order_note(client, shop, order, "א" * 500).status_code == 200


def test_order_note_guards(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop)
    assert (
        client.put(f"{ORDERS}/{order.id}/owner-note", json={"note": "x"}).status_code
        == 401
    )
    consumer = make_user(db, email="c4038@example.com")
    assert (
        _order_note(
            client, shop, order, SECRET, headers=auth_header(consumer)
        ).status_code
        == 403
    )


# --- the customer note ----------------------------------------------------------


def _rows(db, shop):
    db.expire_all()
    return db.query(ProducerCustomerNote).filter_by(producer_id=shop.producer.id).all()


def test_customer_note_is_created_updated_and_deleted_on_empty(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    res = _customer_note(client, shop, SECRET)
    assert res.status_code == 200, res.text
    assert res.json() == {"phone": PHONE_STORED, "note": SECRET}
    assert _customer_note(client, shop, "לקוחה קבועה").json()["note"] == "לקוחה קבועה"
    rows = _rows(db, shop)
    assert [(r.phone, r.note) for r in rows] == [(PHONE_STORED, "לקוחה קבועה")]
    res = _customer_note(client, shop, "  ")
    assert res.status_code == 200 and res.json() == {
        "phone": PHONE_STORED,
        "note": None,
    }
    assert _rows(db, shop) == []


def test_list_customers_carries_the_note(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    stored_order(
        db, shop, "handed", customer_phone="972529876543", customer_name="יוסי"
    )
    _customer_note(client, shop, SECRET)
    rows = client.get(f"{ORDERS}/customers", headers=shop.headers).json()["customers"]
    assert {r["phone"]: r["note"] for r in rows} == {
        PHONE_STORED: SECRET,
        "972529876543": None,
    }


def test_unknown_phone_is_404_in_hebrew(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    res = _customer_note(client, shop, SECRET, phone="972500000000")
    assert res.status_code == 404
    assert any("֐" <= ch <= "׿" for ch in res.json()["detail"])
    # A deleted account's orders keep an empty phone; that is no one.
    stored_order(db, shop, "handed", customer_phone="")
    assert _customer_note(client, shop, SECRET, phone="").status_code in (404, 422)
    assert _rows(db, shop) == []


def test_another_business_cannot_note_my_customer(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    stored_order(db, shop, "handed")
    assert _customer_note(client, other, SECRET).status_code == 404
    assert _rows(db, other) == [] and _rows(db, shop) == []
    # Her own note stays hers: the other owner's list never shows it.
    _customer_note(client, shop, SECRET)
    stored_order(db, other, "handed")
    (row,) = client.get(f"{ORDERS}/customers", headers=other.headers).json()[
        "customers"
    ]
    assert row["note"] is None


def test_staff_cannot_write_a_customer_note(client, db, flag_on, mails):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    person = _staff(client, db, shop, mails)
    assert _customer_note(
        client, shop, SECRET, headers=auth_header(person)
    ).status_code in (403, 404)
    assert _rows(db, shop) == []


def test_customer_note_guards(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    body = {"phone": PHONE_STORED, "note": SECRET}
    assert client.put(CUSTOMER_NOTE, json=body).status_code == 401
    consumer = make_user(db, email="g4038@example.com")
    assert (
        client.put(CUSTOMER_NOTE, json=body, headers=auth_header(consumer)).status_code
        == 403
    )
    assert _rows(db, shop) == []


def test_a_501_character_customer_note_is_refused(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    assert _customer_note(client, shop, "א" * 501).status_code == 422


def test_the_customer_note_cap_refuses_in_hebrew(client, db, flag_on, monkeypatch):
    from app import limits

    monkeypatch.setitem(limits.CAPS, "customer_notes", 1)
    shop = Shop(db)
    stored_order(db, shop, "handed")
    stored_order(db, shop, "handed", customer_phone="972529876543")
    assert _customer_note(client, shop, SECRET).status_code == 200
    # Updating the row she has is not a new row.
    assert _customer_note(client, shop, "עדכון").status_code == 200
    res = _customer_note(client, shop, SECRET, phone="972529876543")
    assert res.status_code == 409
    assert res.json()["detail"] == limits._CAP_DETAIL["customer_notes"]


def test_the_table_is_capped():
    assert OWNED_TABLE_CAPS["producer_customer_notes"] == "customer_notes"
    assert CAPS["customer_notes"] == 2000


# --- the buyer never sees it ----------------------------------------------------


def test_no_buyer_view_carries_the_note(client, db, flag_on):
    shop = Shop(db)
    buyer = make_user(db, email="b4038@example.com")
    order = stored_order(
        db,
        shop,
        "confirmed",
        user_id=buyer.id,
        owner_note=SECRET,
        idempotency_key="k4038",
    )
    token = status_token_for("k4038")
    order.status_token_hash = token_hash(token)
    db.commit()
    assert SECRET not in str(buyer_view(db, order))
    status = client.post("/product-orders/status", json={"token": token})
    assert status.status_code == 200, status.text
    mine = client.get("/users/me/product-orders", headers=auth_header(buyer))
    assert mine.status_code == 200, mine.text
    assert len(mine.json()["orders"]) == 1  # control: the read saw the order
    for text in (status.text, mine.text):
        assert SECRET not in text and "owner_note" not in text
    # The business does see it — the same order, the same field.
    assert SECRET in client.get(ORDERS, headers=shop.headers).text


def test_no_message_carries_either_note(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="m4038@example.com")
    db.add(
        ProducerCustomerNote(
            producer_id=shop.producer.id, phone=PHONE_STORED, note=SECRET
        )
    )
    db.commit()
    for kind in PRODUCT_ORDER_NOTICE_KINDS:
        for channel in PRODUCT_ORDER_NOTICE_CHANNELS:
            status = "handed" if kind == "review_request" else "confirmed"
            if kind in ("new_order", "business_reminder"):
                status = "pending"
            order = stored_order(
                db,
                shop,
                status,
                owner_note=SECRET,
                user_id=buyer.id,
                idempotency_key=f"{kind}-{channel}",
            )
            owe_now(db, order, kind, channel)
    outbox.dispatch_due(db, limit=100)
    sent = [repr(t) for _, t, _ in wire.wa] + [f"{s}\n{b}" for _, s, b, _ in wire.mail]
    # Control: the run produced messages, one of them naming the buyer.
    assert len(sent) >= 4 and any("דנה לוי" in m for m in sent)
    assert not [m for m in sent if SECRET in m]


# --- privacy ----------------------------------------------------------------------


def test_deleting_the_account_drops_both_notes(db, flag_on):
    shop, other = Shop(db), Shop(db)
    buyer = make_user(db, email="p4038@example.com")
    mine = stored_order(db, shop, "handed", user_id=buyer.id, owner_note=SECRET)
    stranger = stored_order(
        db, shop, "handed", customer_phone="972529876543", owner_note="אחר"
    )
    for producer, phone in (
        (shop, PHONE_STORED),
        (shop, "972529876543"),
        (other, PHONE_STORED),
    ):
        db.add(
            ProducerCustomerNote(
                producer_id=producer.producer.id, phone=phone, note=SECRET
            )
        )
    db.commit()
    release_buyer_orders(db, buyer.id)
    db.commit()
    db.expire_all()
    assert db.get(ProductOrder, mine.id).owner_note is None
    assert db.get(ProductOrder, stranger.id).owner_note == "אחר"
    left = {(r.producer_id, r.phone) for r in db.query(ProducerCustomerNote).all()}
    # Hers at the business she ordered from goes; another customer's stays, and
    # so does a note at a business she never ordered from through her account.
    assert left == {
        (shop.producer.id, "972529876543"),
        (other.producer.id, PHONE_STORED),
    }


@pytest.mark.parametrize("path", [f"{ORDERS}/customers/note"])
def test_the_customer_route_is_not_shadowed_by_the_order_route(
    client, db, flag_on, path
):
    """`customers` is not a UUID: a PUT there must reach the customer route."""
    shop = Shop(db)
    stored_order(db, shop, "handed")
    res = client.put(
        path, json={"phone": PHONE_STORED, "note": SECRET}, headers=shop.headers
    )
    assert res.status_code == 200 and res.json()["phone"] == PHONE_STORED


def test_deletion_clears_notes_on_her_verified_phone_at_any_business(db):
    """A note at a business she ordered from as a guest is keyed by her phone.
    Her verified phone is proved hers, so it goes; an unverified one stays."""
    from app.utils.clock import utc_now

    shop, other = Shop(db), Shop(db)
    buyer = make_user(db, email="v4038@example.com")
    buyer.phone = "0" + PHONE_STORED[3:]
    buyer.phone_verified_at = utc_now()
    unverified = make_user(db, email="u4038@example.com")
    unverified.phone = "0529876543"
    for producer, phone in (
        (shop, PHONE_STORED),
        (other, PHONE_STORED),
        (other, "972529876543"),
    ):
        db.add(
            ProducerCustomerNote(
                producer_id=producer.producer.id, phone=phone, note=SECRET
            )
        )
    db.commit()
    release_buyer_orders(db, buyer.id)
    release_buyer_orders(db, unverified.id)
    db.commit()
    db.expire_all()
    left = {(r.producer_id, r.phone) for r in db.query(ProducerCustomerNote).all()}
    assert left == {(other.producer.id, "972529876543")}


def test_two_first_saves_at_once_do_not_answer_500(client, db, flag_on, monkeypatch):
    """The other tab inserts the same (business, phone) between this save's
    lookup and its insert: the unique constraint refuses this insert, and the
    route overwrites the winner instead of failing."""
    from app.database import SessionLocal
    from app.routers import product_order_notes as route

    shop = Shop(db)
    stored_order(db, shop, "handed")
    real_cap = route.enforce_cap

    def other_tab_wins(held, key):
        real_cap(held, key)
        with SessionLocal() as other:
            other.add(
                ProducerCustomerNote(
                    producer_id=shop.producer.id,
                    phone=PHONE_STORED,
                    note="מהלשונית השנייה",
                )
            )
            other.commit()

    monkeypatch.setattr(route, "enforce_cap", other_tab_wins)
    res = _customer_note(client, shop, SECRET)
    assert res.status_code == 200, res.text
    db.expire_all()
    rows = db.query(ProducerCustomerNote).filter_by(producer_id=shop.producer.id).all()
    assert [r.note for r in rows] == [SECRET]
