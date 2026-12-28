"""MEH-4127 — «הזמנה דרך מהמקור» on a review whose author received an order
from that business through the site (a handed product order). Computed when
the reviews are read; nothing is stored on the review.

Cells: no reviews · one review with the label · many, mixed (handed here /
an order still open / declined / cancelled / handed by ANOTHER business / a
guest order / no order at all). The label leaves the order of reviews and the
rating counts as they were. The POST and the owner-reply PUT answer with it too.
"""
from types import SimpleNamespace

import pytest

from _test_meh3263_order_route__common import stored_order
from conftest import auth_header, make_producer, make_user
from app.models.models import ContactClick, ProducerReview

PATHS = ["/producers/{pid}/reviews", "/reviews?producer_id={pid}"]


def _rows(client, path, pid):
    r = client.get(path.format(pid=pid))
    assert r.status_code == 200, r.text
    body = r.json()
    return body["reviews"] if isinstance(body, dict) else body


def _review(db, producer, user, stars=5):
    db.add(ProducerReview(producer_id=producer.id, user_id=user.id, stars=stars, body="טעים מאוד באמת"))
    db.commit()


def _order(db, producer, user, status):
    return stored_order(db, SimpleNamespace(producer=producer), status, user_id=user.id)


@pytest.mark.parametrize("path", PATHS)
def test_no_reviews_is_an_empty_list(client, db, path):
    producer = make_producer(db)
    assert _rows(client, path, producer.id) == []


@pytest.mark.parametrize("path", PATHS)
def test_one_review_by_a_buyer_who_received_an_order(client, db, path):
    producer = make_producer(db)
    buyer = make_user(db, email="buyer@test.com", name="דנה כהן")
    _order(db, producer, buyer, "handed")
    _review(db, producer, buyer)
    (row,) = _rows(client, path, producer.id)
    assert row["ordered_here"] is True


@pytest.mark.parametrize("path", PATHS)
def test_many_reviews_only_the_received_order_is_labelled(client, db, path):
    producer = make_producer(db)
    elsewhere = make_producer(db, name="בית עסק אחר")
    people = {
        key: make_user(db, email=f"{key}@test.com", name=f"{key} כהן")
        for key in ("handed", "pending", "confirmed", "declined", "cancelled", "other_shop", "none")
    }
    for status in ("handed", "pending", "confirmed", "declined", "cancelled"):
        _order(db, producer, people[status], status)
    _order(db, elsewhere, people["other_shop"], "handed")
    # A guest's handed order has no account; it marks nobody.
    stored_order(db, SimpleNamespace(producer=producer), "handed", user_id=None)
    for user in people.values():
        _review(db, producer, user)
    by_name = {row["user_name"]: row["ordered_here"] for row in _rows(client, path, producer.id)}
    assert by_name == {
        "handed כ.": True,
        "pending כ.": False,
        "confirmed כ.": False,
        "declined כ.": False,
        "cancelled כ.": False,
        "other_shop כ.": False,
        "none כ.": False,
    }


def test_order_and_counts_are_the_same_with_and_without_the_label(client, db):
    producer = make_producer(db)
    buyer = make_user(db, email="buyer@test.com", name="דנה כהן")
    other = make_user(db, email="other@test.com", name="מיכל לוי")
    _review(db, producer, buyer, stars=4)
    _review(db, producer, other, stars=2)
    before = client.get(f"/producers/{producer.id}/reviews").json()
    _order(db, producer, buyer, "handed")
    _order(db, producer, buyer, "handed")  # two received orders, one review
    after = client.get(f"/producers/{producer.id}/reviews").json()
    assert [r["id"] for r in after["reviews"]] == [r["id"] for r in before["reviews"]]
    assert after["total"] == before["total"] == 2
    assert after["rating_counts"] == before["rating_counts"]
    assert sorted(r["ordered_here"] for r in after["reviews"]) == [False, True]


@pytest.mark.parametrize(("status", "expected"), [("handed", True), ("confirmed", False)])
def test_post_answers_with_the_label(client, db, status, expected):
    producer = make_producer(db)
    buyer = make_user(db, email="buyer@test.com", name="דנה כהן")
    _order(db, producer, buyer, status)
    db.add(ContactClick(producer_id=producer.id, user_id=buyer.id, method="phone"))
    db.commit()
    r = client.post(
        f"/producers/{producer.id}/reviews",
        json={"stars": 5, "body": "טעים מאוד באמת, נחזור"},
        headers=auth_header(buyer),
    )
    assert r.status_code in (200, 201), r.text
    assert r.json()["ordered_here"] is expected


@pytest.mark.parametrize(("status", "expected"), [("handed", True), ("declined", False)])
def test_owner_reply_answers_with_the_label(client, db, status, expected):
    producer = make_producer(db)
    owner = make_user(db, role="producer", email="owner@test.com")
    owner.producer_id = producer.id
    buyer = make_user(db, email="buyer@test.com", name="דנה כהן")
    db.commit()
    _order(db, producer, buyer, status)
    _review(db, producer, buyer)
    review = db.query(ProducerReview).filter_by(producer_id=producer.id).one()
    r = client.put(
        f"/reviews/{review.id}/reply",
        json={"reply": "תודה רבה על המילים החמות, נשמח לראותך שוב"},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text
    assert r.json()["ordered_here"] is expected
