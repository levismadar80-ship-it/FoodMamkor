"""MEH-4821 (Sapir 01/01/2027): money that may have to come back is said by all.

An order, a surprise bag, a place in a group buy and a sign-up are cancelled for
real, by the customer and by the business, when she may have paid and when she
could not have. Then every place that tells about it is asked one question: does
it say whom to ask, or what to return? One that keeps quiet fails, and so does
one that speaks of a refund nobody is owed.

The site holds no money and never knows who paid, so no place may promise it.
"""

# ruff: noqa: F811 — fixtures reused from other test files are injected by name.

from datetime import timedelta

import pytest

from app.models.models import Producer
from tests.conftest import auth_header, make_user
from tests.test_email_quota_wait import resend  # noqa: F401
from tests.test_email_still_true import HER, _site_event, out  # noqa: F401
from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.services.group_buy_expiry import expire_unfunded_group_buys
from app.services.product_order_sweeper import expire_due
from app.utils.clock import utc_now
from tests.test_meh2109_customer_order_tools import _call as buyer_call
from tests.test_meh2109_customer_order_tools import _ok
from tests.test_meh3227_delist_cascade import _business, _experience, _signup
from tests.test_meh3897_prepay_emails import ADVANCE, DEPOSIT, _group, _reserve
from tests.test_one_order_everywhere import (  # noqa: F401
    _on,
    everywhere,
    flag_on,
    sent,
)
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

AT_PICKUP = {"methods": ["cash"], "timing": "on_pickup", "note": None}
TERMS = {"at pickup": AT_PICKUP, "ahead": ADVANCE, "a deposit": DEPOSIT}
ASK_THEM = "אם כבר שילמתם, הכסף עבר ישירות אל"  # to the customer
YOURS_TO_RETURN = ("ההחזר הוא באחריותכם", "צריך להחזיר")  # to the business


def _told(texts, *words):
    return any(word in text for text in texts for word in words)


def _mail(out, *kinds):
    texts = [text for kind, text in out if kind in kinds]
    assert texts, f"no email of {kinds}, only {[kind for kind, _ in out]}"
    return texts


def _all(places, want):
    return dict.fromkeys(places, want)


by_whom = pytest.mark.parametrize("who", ["she cancels", "the business cancels"])
any_terms = pytest.mark.parametrize("terms", TERMS)


@by_whom
@pytest.mark.parametrize("terms", [*TERMS, "marked by the business"])
def test_an_order(everywhere, who, terms):
    at = everywhere({"qty": 2})
    at.shop.producer.payment_info = TERMS.get(terms, AT_PICKUP)
    # The next free hour may be this morning's: she can cancel right up to it.
    at.db.query(ProducerOrderSettings).update({"cancel_cutoff_hours": 0})
    at.db.commit()
    order_id = at.order().json()["id"]
    at.owner_does(order_id, "confirm")
    if terms not in TERMS:
        at.owner_does(order_id, "payments", amount_agorot=1000, method="bit")
    at.messages()
    one = {"order_id": order_id}
    if who == "she cancels":
        answer = at.client.post(
            "/product-orders/status/cancel", json=one, headers=auth_header(at.buyer)
        )
        assert answer.status_code == 200, answer.text
    else:
        at.owner_does(order_id, "cancel", note="התנור התקלקל")
    texts = at.texts()
    assert texts
    places = {
        "the order page": at.views(order_id)["the order page"]["refund_note"],
        "her AI app": _ok(buyer_call(at.client, at.hers, "get_my_order", one))[
            "refund_note"
        ],
        "the email": _told(texts, ASK_THEM, *YOURS_TO_RETURN),
    }
    assert places == _all(places, terms != "at pickup")


@by_whom
@any_terms
def test_a_bag(client, db, rescue_on, shop, resend, out, who, terms):
    offer = _seed_offer(db, shop["location"])
    db.get(Producer, offer.location.producer_id).payment_info = TERMS[terms]
    db.commit()
    buyer, order = _reserve(client, db, offer, HER)
    out.clear()
    if who == "she cancels":
        path, user = f"/rescue/orders/{order['id']}/cancel", buyer
    else:
        path, user = f"/rescue/offers/{offer.id}/cancel", shop["owner"]
    answer = client.post(path, headers=auth_header(user))
    assert answer.status_code == 200, answer.text
    places = {
        "the business's email": _told([t for _, t in out], *YOURS_TO_RETURN),
    }
    if who != "she cancels":
        places["her email"] = _told(_mail(out, "rescue_cancelled"), ASK_THEM)
        mine = client.get("/rescue/orders/mine", headers=auth_header(buyer)).json()
        places["her page"] = mine[0]["may_have_paid"]
    assert places == _all(places, terms != "at pickup")


@by_whom
@any_terms
def test_a_place_in_a_group(client, db, resend, out, who, terms):
    group, owner, (_first, her) = _group(db, info=TERMS[terms], min_participants=1)
    her.email_verified = True
    db.commit()
    if who == "she cancels":
        left = client.delete(f"/group-buys/{group.id}/commit", headers=auth_header(her))
        assert left.status_code == 200, left.text
        page, kind = left.json()["refund_note"], "group_buy_left"
    else:
        answer = client.patch(
            f"/group-buys/{group.id}/status",
            json={"status": "cancelled", "expected_status": "funded"},
            headers=auth_header(owner),
        )
        assert answer.status_code == 200, answer.text
        shown = client.get(f"/group-buys/{group.id}", headers=auth_header(her))
        page, kind = shown.json()["refund_note"], "group_buy_cancelled"
    places = {
        "her page": page,
        "her email": _told(_mail(out, kind), ASK_THEM),
        "the business's email": _told([t for _, t in out], *YOURS_TO_RETURN),
    }
    assert places == _all(places, terms != "at pickup")


PRICES = {
    "free": {},
    "a price": {"price": 120},
    "a price on request": {"price_on_request": True},
}


def _workshop(db, price):
    _, owner = _business(db)
    if "price" in price:
        price = {"price_per_person": price["price"]}
    return _experience(db, owner, **price), owner


@pytest.mark.parametrize("make", [_site_event, _workshop], ids=["event", "workshop"])
@by_whom
@pytest.mark.parametrize("price", PRICES)
def test_a_sign_up(client, db, resend, out, make, who, price):
    asks = PRICES[price]
    item, owner = make(db, **asks) if make is _site_event else make(db, asks)
    reg = _signup(db, item, HER)
    if who == "she cancels":
        answer = client.post(f"/registrations/{reg.cancel_token}/cancel")
        assert answer.status_code == 200, answer.text
        places = {
            "her page": answer.json()["refund_from"] is not None,
            "her email": _told(_mail(out, "signup_cancel_confirmed"), ASK_THEM),
            "the business's email": _told(
                _mail(out, "registration_cancelled"), *YOURS_TO_RETURN
            ),
        }
    else:
        kind = "events" if make is _site_event else "experiences"
        answer = client.delete(f"/{kind}/{item.id}", headers=auth_header(owner))
        assert answer.status_code == 200, answer.text
        places = {"her email": _told(_mail(out, "registration_dropped"), ASK_THEM)}
    assert places == _all(places, price != "free")


def test_a_place_on_the_waiting_list_is_owed_nothing(client, db, resend, out):
    event, _ = _site_event(db, price=120)
    reg = _signup(db, event, HER)
    reg.status = "waitlisted"
    db.commit()
    answer = client.post(f"/registrations/{reg.cancel_token}/cancel")
    assert answer.json()["refund_from"] is None
    assert not _told([t for _, t in out], ASK_THEM, *YOURS_TO_RETURN)


# --- the site closes it, and nobody pressed a button ---------------------------
# A business taken off gets one email about everything that was cancelled. Its
# line starts with "if you were paid", so it may also be there when nobody was.


def _taken_off(client, db, producer_id):
    admin = make_user(db, role="admin", email="admin@refund.example.com")
    path = f"/admin/producers/{producer_id}/toggle-status"
    answer = client.post(path, headers=auth_header(admin))
    assert answer.status_code == 200, answer.text


@any_terms
def test_an_order_whose_change_nobody_answered(everywhere, terms):
    """Only an accepted order is paid for, and a change is proposed before that."""
    at = everywhere({"qty": 2})
    at.shop.producer.payment_info = TERMS[terms]
    at.db.commit()
    order_id = at.order().json()["id"]
    at.owner_does(order_id, "propose-change", total_agorot=7000, note="בלי אחת")
    at.texts()
    order = at.db.get(ProductOrder, order_id)
    order.expires_at = utc_now() - timedelta(minutes=1)
    at.db.commit()
    assert expire_due(at.db) == 1
    texts = at.texts()
    one = {"order_id": order_id}
    places = {
        "the order page": at.views(order_id)["the order page"]["refund_note"],
        "her AI app": _ok(buyer_call(at.client, at.hers, "get_my_order", one))[
            "refund_note"
        ],
        "her email": _told(texts, ASK_THEM),
        "the business's email": _told(texts, *YOURS_TO_RETURN),
    }
    assert places == _all(places, False), texts


@any_terms
def test_a_bag_of_a_business_taken_off(client, db, rescue_on, shop, resend, out, terms):
    offer = _seed_offer(db, shop["location"])
    producer = db.get(Producer, offer.location.producer_id)
    producer.payment_info = TERMS[terms]
    db.commit()
    buyer, _order = _reserve(client, db, offer, HER)
    out.clear()
    _taken_off(client, db, producer.id)
    mine = client.get("/rescue/orders/mine", headers=auth_header(buyer)).json()
    places = {
        "her page": mine[0]["may_have_paid"],
        "her email": _told(_mail(out, "rescue_cancelled"), ASK_THEM),
    }
    assert places == _all(places, terms != "at pickup"), out
    assert _told(_mail(out, "page_hidden"), *YOURS_TO_RETURN)


@pytest.mark.parametrize("how", ["the deadline passes", "the business is taken off"])
@any_terms
def test_a_group_the_site_closes(client, db, resend, out, how, terms):  # noqa: PLR0913
    goal = 9 if how == "the deadline passes" else 1
    group, _owner, (_first, her) = _group(db, info=TERMS[terms], min_participants=goal)
    her.email_verified = True
    if goal > 1:
        group.status, group.deadline = "open", utc_now() - timedelta(minutes=1)
    db.commit()
    if goal > 1:
        expire_unfunded_group_buys(db)
        kind = "group_buy_expired"
    else:
        _taken_off(client, db, group.producer_id)
        kind = "group_buy_cancelled"
    places = {"her email": _told(_mail(out, kind), ASK_THEM)}
    if goal > 1:  # the page of a business that was taken off is gone with it
        shown = client.get(f"/group-buys/{group.id}", headers=auth_header(her))
        places["her page"] = shown.json()["refund_note"]
        places["the business's email"] = _told([t for _, t in out], *YOURS_TO_RETURN)
    else:
        assert _told(_mail(out, "page_hidden"), *YOURS_TO_RETURN)
    assert places == _all(places, terms != "at pickup"), out


@pytest.mark.parametrize("make", [_site_event, _workshop], ids=["event", "workshop"])
@pytest.mark.parametrize("price", PRICES)
def test_a_sign_up_at_a_business_taken_off(client, db, resend, out, make, price):  # noqa: PLR0913
    asks = PRICES[price]
    item, owner = make(db, **asks) if make is _site_event else make(db, asks)
    _signup(db, item, HER)
    _taken_off(client, db, owner.producer_id)
    hers = _told(_mail(out, "registration_dropped"), ASK_THEM)
    assert hers == (price != "free"), out
    assert _told(_mail(out, "page_hidden"), *YOURS_TO_RETURN)
