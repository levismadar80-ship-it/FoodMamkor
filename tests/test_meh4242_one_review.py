"""MEH-4242 — one review system: a collected rescue bag rates the business.

Before: POST /rescue/orders/{id}/review wrote `rescue_reviews` only. Its stars
never reached the business rating, its comment was never moderated, and the
buyer — who had certainly been in touch with the business — still could not
leave a business review without clicking a contact button first. Two writers
for one fact ("this buyer rated this business").

After: the bag rating goes through the one review writer in
`app.routers.reviews` (moderation, aggregates, owner mail), with
source="order". `rescue_reviews` keeps only what is about the bag
(contents chips, highlight chips, photo).
"""

import uuid
from datetime import timedelta

import pytest

from conftest import auth_header, make_user

from app.models.models import Producer, ProducerReview, RescueReview
from app.models.product_orders import ProductOrder
from app.utils.clock import utc_now
from app.services import review_public_writes

# Fixtures and the seed helper of the rescue suite, reused rather than copied.
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401


def _handed_order(client, db, shop, email):  # noqa: F811
    offer = _seed_offer(db, shop["location"], qty_total=2)
    buyer = make_user(db, email=email)
    db.commit()
    order = client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(buyer),
    ).json()
    handed = client.post(
        f"/rescue/orders/{order['id']}/handed", headers=auth_header(shop["owner"])
    )
    assert handed.status_code == 200, handed.text
    return buyer, order


def _rate(client, buyer, order, **body):
    return client.post(
        f"/rescue/orders/{order['id']}/review",
        json={"rating": 4, **body},
        headers=auth_header(buyer),
    )


def _business_reviews(db, shop):  # noqa: F811
    db.expire_all()
    return (
        db.query(ProducerReview)
        .filter(ProducerReview.producer_id == shop["producer"].id)
        .all()
    )


def test_a_bag_rating_becomes_the_business_review(client, db, shop, rescue_on):  # noqa: F811
    buyer, order = _handed_order(client, db, shop, "bag1@example.com")
    r = _rate(client, buyer, order, contents_tags=["לחם"])
    assert r.status_code == 201, r.text

    reviews = _business_reviews(db, shop)
    assert len(reviews) == 1
    assert reviews[0].user_id == buyer.id
    assert reviews[0].stars == 4
    assert reviews[0].source == "order"

    producer = db.query(Producer).filter(Producer.id == shop["producer"].id).one()
    assert producer.reviews_count == 1
    assert float(producer.avg_rating) == 4.0


def test_the_bag_review_shows_ordered_here(client, db, shop, rescue_on):  # noqa: F811
    buyer, order = _handed_order(client, db, shop, "bag2@example.com")
    assert _rate(client, buyer, order).status_code == 201
    page = client.get(f"/producers/{shop['producer'].id}/reviews").json()
    assert [item["ordered_here"] for item in page["reviews"]] == [True]


def test_a_comment_is_the_review_body_and_is_not_kept_twice(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    monkeypatch,
):
    monkeypatch.setattr(review_public_writes, "_moderate_review_body", lambda body: "APPROVED")
    buyer, order = _handed_order(client, db, shop, "bag3@example.com")
    r = _rate(client, buyer, order, comment="לחם טרי ועוגיות מעולות")
    assert r.status_code == 201, r.text
    assert _business_reviews(db, shop)[0].body == "לחם טרי ועוגיות מעולות"
    assert db.query(RescueReview).one().comment is None


def test_a_rejected_comment_writes_nothing(client, db, shop, rescue_on, monkeypatch):  # noqa: F811
    monkeypatch.setattr(review_public_writes, "_moderate_review_body", lambda body: "REJECTED")
    buyer, order = _handed_order(client, db, shop, "bag4@example.com")
    r = _rate(client, buyer, order, comment="טקסט שהמודל דוחה כאן")
    assert r.status_code == 422
    assert _business_reviews(db, shop) == []
    assert db.query(RescueReview).count() == 0


def test_an_earlier_business_review_is_not_overwritten(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    monkeypatch,
):
    monkeypatch.setattr(review_public_writes, "_moderate_review_body", lambda body: "APPROVED")
    buyer, order = _handed_order(client, db, shop, "bag5@example.com")
    first = client.post(
        f"/producers/{shop['producer'].id}/reviews",
        json={"stars": 5, "body": "ביקורת מלאה שכתבתי קודם"},
        headers=auth_header(buyer),
    )
    assert first.status_code in (200, 201), first.text

    r = _rate(client, buyer, order, comment="משהו אחר לגמרי על הסל")
    assert r.status_code == 201, r.text
    reviews = _business_reviews(db, shop)
    assert [(rv.stars, rv.body) for rv in reviews] == [(5, "ביקורת מלאה שכתבתי קודם")]
    assert db.query(RescueReview).count() == 1


def test_a_handed_bag_opens_the_business_review_form(client, db, shop, rescue_on):  # noqa: F811
    """The contact gate of POST /producers/{id}/reviews: a collected bag is
    proof of contact, as a handed product order already is through its link."""
    buyer, _order = _handed_order(client, db, shop, "bag6@example.com")
    r = client.post(
        f"/producers/{shop['producer'].id}/reviews",
        json={"stars": 5, "body": "קניתי סל והיה מצוין באמת"},
        headers=auth_header(buyer),
    )
    assert r.status_code in (200, 201), r.text
    assert _business_reviews(db, shop)[0].source == "order"


def test_a_reserved_bag_does_not_open_the_form(client, db, shop, rescue_on):  # noqa: F811
    """Only a bag she received: a reservation alone proves nothing."""
    offer = _seed_offer(db, shop["location"], qty_total=2)
    buyer = make_user(db, email="bag7@example.com")
    db.commit()
    client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(buyer),
    )
    r = client.post(
        f"/producers/{shop['producer'].id}/reviews",
        json={"stars": 5, "body": "עוד לא אספתי אבל בטוח טוב"},
        headers=auth_header(buyer),
    )
    assert r.status_code == 403


def _product_order(db, shop, buyer, status):  # noqa: F811
    now = utc_now()
    db.add(
        ProductOrder(
            producer_id=shop["producer"].id,
            user_id=buyer.id,
            customer_name="דנה לוי",
            customer_phone="+972501234567",
            fulfilment="pickup",
            slot_start=now - timedelta(days=1),
            slot_end=now - timedelta(days=1, hours=-1),
            estimated_total_agorot=5600,
            status=status,
        )
    )
    db.commit()


@pytest.mark.parametrize("case", [("handed", 201), ("confirmed", 403)])
def test_a_handed_product_order_opens_the_business_review_form(
    client,
    db,
    shop,  # noqa: F811
    monkeypatch,
    case,
):
    """The product-order half of the gate: only an order she received."""
    status, expected = case
    monkeypatch.setattr(review_public_writes, "_moderate_review_body", lambda body: "APPROVED")
    buyer = make_user(db, email=f"po-{status}@example.com")
    db.commit()
    _product_order(db, shop, buyer, status)
    r = client.post(
        f"/producers/{shop['producer'].id}/reviews",
        json={"stars": 5, "body": "הזמנתי עוגה והיא הייתה מצוינת"},
        headers=auth_header(buyer),
    )
    assert r.status_code == expected, r.text
    if expected == 201:
        assert _business_reviews(db, shop)[0].source == "order"


def test_a_short_bag_comment_stays_with_the_bag(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    monkeypatch,
):
    """Under the review form's 10 characters the business review is stars
    only, and the text is kept with the bag, not dropped and not published."""
    monkeypatch.setattr(review_public_writes, "_moderate_review_body", lambda body: "APPROVED")
    buyer, order = _handed_order(client, db, shop, "bag-short@example.com")
    r = _rate(client, buyer, order, comment="טעים")
    assert r.status_code == 201, r.text
    assert [(rv.stars, rv.body) for rv in _business_reviews(db, shop)] == [(4, None)]
    assert db.query(RescueReview).one().comment == "טעים"


def test_a_bag_comment_over_500_is_refused(client, db, shop, rescue_on):  # noqa: F811
    """The form's 500, so nothing is cut silently."""
    buyer, order = _handed_order(client, db, shop, "bag-long@example.com")
    r = _rate(client, buyer, order, comment="א" * 501)
    assert r.status_code == 422
    assert _business_reviews(db, shop) == []


def test_a_second_rating_of_the_bag_leaves_the_review_alone(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
):
    buyer, order = _handed_order(client, db, shop, "bag8@example.com")
    assert _rate(client, buyer, order, rating=2).status_code == 201
    assert _rate(client, buyer, order, rating=5).status_code == 409
    assert [rv.stars for rv in _business_reviews(db, shop)] == [2]


def test_the_owner_rating_her_own_bag_writes_no_review_and_keeps_the_comment(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
):
    """Guard 2 (her own business) skips the business review; the bag row
    is saved and keeps the comment, so no text is lost.

    Since MEH-3691 the route refuses an owner's own bag, so the order is
    placed by a buyer and then handed to the owner: it stands for a bag she
    reserved before that guard shipped, which the review route still meets."""
    from app.models.rescue import RescueOrder

    owner = shop["owner"]
    _buyer, order = _handed_order(client, db, shop, "bag-own@example.com")
    db.query(RescueOrder).filter(RescueOrder.id == order["id"]).update(
        {"user_id": owner.id}
    )
    db.commit()
    r = _rate(client, owner, order, comment="בדיקה של הסל שלי")
    assert r.status_code == 201, r.text
    assert _business_reviews(db, shop) == []
    assert db.query(RescueReview).one().comment == "בדיקה של הסל שלי"


def test_a_stars_only_bag_rating_is_listed_without_a_body(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
):
    buyer, order = _handed_order(client, db, shop, "bag9@example.com")
    assert _rate(client, buyer, order, rating=5).status_code == 201
    page = client.get(f"/producers/{shop['producer'].id}/reviews").json()
    assert [(item["stars"], item["body"]) for item in page["reviews"]] == [(5, None)]


def _own_photo(buyer, folder="reviews"):
    from app.services import image_ownership, people_photos

    key = image_ownership.owner_key(buyer.id)
    if folder == people_photos.REVIEWS:
        return people_photos.url_of(people_photos.new_id(folder, key))
    return f"https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/{key}/{folder}/{uuid.uuid4().hex}.jpg"


def _photos(review):
    return [p.url for p in review.photos]


def _mine(client, buyer, order):
    rows = client.get("/rescue/orders/mine", headers=auth_header(buyer)).json()
    return next(row for row in rows if row["id"] == order["id"])


def test_a_bag_photo_is_on_the_business_review_and_not_kept_twice(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    monkeypatch,
):
    monkeypatch.setattr(review_public_writes, "_moderate_review_body", lambda body: "APPROVED")
    buyer, order = _handed_order(client, db, shop, "bag-photo@example.com")
    url = _own_photo(buyer)
    r = _rate(client, buyer, order, comment="לחם טרי ועוגיות מעולות", photo_url=url)
    assert r.status_code == 201, r.text
    assert [_photos(rv) for rv in _business_reviews(db, shop)] == [[url]]
    assert db.query(RescueReview).one().photo_url is None
    page = client.get(f"/producers/{shop['producer'].id}/reviews").json()
    assert page["reviews"][0]["photos"] == [url]


@pytest.mark.parametrize("url", ["javascript:alert(1)", "https://example.com/x.jpg"])
def test_a_private_bag_rating_takes_no_photo_from_elsewhere(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    url,
):
    """A private rating is kept on the bag, past the business review's check."""
    buyer, order = _handed_order(client, db, shop, "bag-link@example.com")
    r = _rate(client, buyer, order, photo_url=url, public=False)
    assert r.status_code == 403, r.text
    assert db.query(RescueReview).count() == 0


def test_a_photo_that_skipped_the_check_writes_nothing(client, db, shop, rescue_on):  # noqa: F811
    """Her own upload, but not through /upload/review-photo: no metadata
    clean-up and no AI check ran on it, so it may not become public."""
    buyer, order = _handed_order(client, db, shop, "bag-raw@example.com")
    r = _rate(client, buyer, order, photo_url=_own_photo(buyer, "gallery"))
    assert r.status_code == 403, r.text
    assert _business_reviews(db, shop) == []
    assert db.query(RescueReview).count() == 0


def test_a_photo_after_an_earlier_review_stays_with_the_bag(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
):
    buyer, order = _handed_order(client, db, shop, "bag-late@example.com")
    db.add(ProducerReview(producer_id=shop["producer"].id, user_id=buyer.id, stars=5))
    db.commit()
    url = _own_photo(buyer)
    assert _rate(client, buyer, order, photo_url=url).status_code == 201
    assert [_photos(rv) for rv in _business_reviews(db, shop)] == [[]]
    assert db.query(RescueReview).one().photo_url == url


def test_a_rating_promised_as_private_never_goes_public(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
):
    """The form opened while she had a review of the business; she deleted it
    on another screen before she sent the bag's rating."""
    buyer, order = _handed_order(client, db, shop, "bag-told@example.com")
    assert _rate(client, buyer, order, public=False).status_code == 201
    assert _business_reviews(db, shop) == []
    assert db.query(RescueReview).count() == 1


def test_a_photo_kept_with_the_bag_goes_with_the_account_or_the_business(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
):
    from app.services.user_deletion import _capture_image_urls

    buyer, order = _handed_order(client, db, shop, "bag-bye@example.com")
    url = _own_photo(buyer)
    r = _rate(client, buyer, order, photo_url=url, public=False)
    assert r.status_code == 201, r.text
    stranger = make_user(db, role="consumer", email="bag-stranger@example.com")
    assert url in _capture_image_urls(db, buyer, None)[0]
    assert url in _capture_image_urls(db, stranger, shop["producer"].id)[0]
    assert url not in _capture_image_urls(db, stranger, None)[0]


def test_a_review_that_won_the_race_gets_nothing_from_the_bag(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    monkeypatch,
):
    """She sent the business form in another tab: the pair is taken between the
    check and the insert. Her text and photo stay with the bag."""
    monkeypatch.setattr(review_public_writes, "_moderate_review_body", lambda body: "APPROVED")
    buyer, order = _handed_order(client, db, shop, "bag-race@example.com")
    db.add(ProducerReview(producer_id=shop["producer"].id, user_id=buyer.id, stars=5))
    db.commit()
    monkeypatch.setattr(review_public_writes, "_own_review", lambda *_a: None)
    url = _own_photo(buyer)
    r = _rate(client, buyer, order, comment="טקסט שנכתב על הסל", photo_url=url)
    assert r.status_code == 201, r.text
    reviews = _business_reviews(db, shop)
    assert [(rv.stars, rv.body, _photos(rv)) for rv in reviews] == [(5, None, [])]
    bag = db.query(RescueReview).one()
    assert (bag.comment, bag.photo_url) == ("טקסט שנכתב על הסל", url)


def test_the_bag_page_knows_whether_the_rating_goes_public(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
):
    """The form promises «on the business page» only where that is true."""
    buyer, order = _handed_order(client, db, shop, "bag-says@example.com")
    assert _mine(client, buyer, order)["review_goes_public"] is True
    db.add(ProducerReview(producer_id=shop["producer"].id, user_id=buyer.id, stars=5))
    db.commit()
    assert _mine(client, buyer, order)["review_goes_public"] is False


def test_before_the_hand_over_nothing_is_promised(client, db, shop, rescue_on):  # noqa: F811
    offer = _seed_offer(db, shop["location"], qty_total=2)
    buyer = make_user(db, email="bag-wait@example.com")
    db.commit()
    order = client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(buyer),
    ).json()
    assert _mine(client, buyer, order)["review_goes_public"] is False


# ---------------------------------------------------------------------------
# The guard: one review system, and a new one cannot appear unnoticed.
# ---------------------------------------------------------------------------

# Every table that stores a star rating given by a person, with why it may.
# A new table with a `stars` or `rating` column fails here until it is either
# written through routers/reviews.py `_save_review` or listed with its reason.
RATING_TABLES = {
    "producer_reviews": "the one review of a business (routers/reviews.py)",
    "rescue_reviews": "bag chips and photo; its stars are also written to "
    "producer_reviews by review_from_rescue_bag (MEH-4242)",
    "home_product_ratings": "retired with home products (router deleted in "
    "MEH-3646); no writer, the table waits for its drop migration",
}


def test_no_new_rating_table_without_a_reason():
    from app.database import Base

    found = {
        table.name
        for table in Base.metadata.sorted_tables
        if {"stars", "rating"} & set(table.columns.keys())
    }
    assert found == set(RATING_TABLES), (
        "A table that stores a star rating was added or removed. Write it "
        "through routers/reviews.py `_save_review`, or list it in "
        "RATING_TABLES with the reason it is a separate thing."
    )


def test_one_writer_of_producer_reviews():
    """Reads source text on purpose: what is checked is where a row is built,
    which no request can show (testing.md, MEH-3531 exception for a registry
    check). Seed scripts under backend/scripts are not app code."""
    import pathlib

    app_dir = pathlib.Path(__file__).resolve().parents[1] / "backend" / "app"
    writers = sorted(
        str(path.relative_to(app_dir))
        for path in app_dir.rglob("*.py")
        if "ProducerReview(" in path.read_text(encoding="utf-8")
        and path.name != "engagement.py"  # the class definition itself
    )
    assert writers == ["services/review_public_writes.py"], writers


def _can_write_first(client, shop, viewer=None, page=1):  # noqa: F811
    r = client.get(
        f"/producers/{shop['producer'].id}/reviews",
        params={"page": page},
        headers=auth_header(viewer) if viewer else {},
    )
    assert r.status_code == 200, r.text
    return r.json()["can_write_first"]


def test_the_page_tells_a_bag_buyer_she_may_write(client, db, shop, rescue_on):  # noqa: F811
    """The business page reads this and opens the form without a contact
    click. Before the hand-over, to a guest and to a stranger: no."""
    offer = _seed_offer(db, shop["location"], qty_total=2)
    buyer = make_user(db, email="page1@example.com")
    stranger = make_user(db, email="page2@example.com")
    db.commit()
    order = client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(buyer),
    ).json()
    assert _can_write_first(client, shop, buyer) is False
    handed = client.post(
        f"/rescue/orders/{order['id']}/handed", headers=auth_header(shop["owner"])
    )
    assert handed.status_code == 200, handed.text

    assert _can_write_first(client, shop, buyer) is True
    assert _can_write_first(client, shop, buyer, page=2) is False
    assert _can_write_first(client, shop, stranger) is False
    assert _can_write_first(client, shop) is False


def test_the_page_says_no_once_she_has_a_review(client, db, shop, rescue_on):  # noqa: F811
    """Even hidden, so off the list: an empty form would overwrite it."""
    buyer, order = _handed_order(client, db, shop, "page3@example.com")
    assert _rate(client, buyer, order).status_code == 201
    assert _can_write_first(client, shop, buyer) is False
    db.query(ProducerReview).update({"is_hidden": True})
    db.commit()
    assert _can_write_first(client, shop, buyer) is False


def test_the_page_says_no_where_the_write_is_refused(client, db, shop, rescue_on):  # noqa: F811
    """Guard 2 (her own business) refuses the write, so the page does not
    offer it, though a handed bag is on her account."""
    from app.models.rescue import RescueOrder

    _buyer, order = _handed_order(client, db, shop, "page4@example.com")
    db.query(RescueOrder).filter(RescueOrder.id == order["id"]).update(
        {"user_id": shop["owner"].id}
    )
    db.commit()
    assert _can_write_first(client, shop, shop["owner"]) is False


@pytest.mark.parametrize("case", [("handed", True), ("confirmed", False)])
def test_the_page_tells_a_product_order_buyer(client, db, shop, case):  # noqa: F811
    status, expected = case
    buyer = make_user(db, email=f"page-{status}@example.com")
    db.commit()
    _product_order(db, shop, buyer, status)
    assert _can_write_first(client, shop, buyer) is expected


def test_a_contact_click_from_another_device_is_enough(client, db, shop):  # noqa: F811
    from app.models.models import ContactClick

    caller = make_user(db, email="page5@example.com")
    db.commit()
    assert _can_write_first(client, shop, caller) is False
    db.add(
        ContactClick(producer_id=shop["producer"].id, user_id=caller.id, method="phone")
    )
    db.commit()
    assert _can_write_first(client, shop, caller) is True


def test_the_page_says_no_to_a_competitor(client, db, shop, rescue_on, monkeypatch):  # noqa: F811
    """Guard 2b: the owner of a same-category business bought a bag."""
    buyer, _order = _handed_order(client, db, shop, "page6@example.com")
    assert _can_write_first(client, shop, buyer) is True
    other = Producer(name="משק אחר", city="חיפה", status="approved")
    db.add(other)
    db.flush()
    buyer.producer_id = other.id
    db.commit()
    monkeypatch.setattr(review_public_writes, "_shares_category", lambda *_a: True)
    assert _can_write_first(client, shop, buyer) is False
