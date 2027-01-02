"""MEH-4463: which customer questions a business page does not answer yet."""

from datetime import timedelta
from types import SimpleNamespace as NS

from app.services.customer_questions import QUESTION_IDS, missing_questions
from app.utils.clock import utc_now


def cat(slug):
    return NS(slug=slug)


def product(**kw):
    base = dict(
        price_min=10, price_range=None, variants=[], allergens=["gluten"], may_contain=None,
        no_allergens=False, ingredients="קמח, מים", storage_info="במקרר",
        # A vegetarian product, so the vegan question is answered unless a
        # test says otherwise (20/12).
        is_vegan=False, is_vegetarian=True,
    )
    base.update(kw)
    return NS(**base)


def business(cats=("bread",), products=None, **kw):
    base = dict(
        kind="producer", categories=[cat(c) for c in cats],
        products=[product()] if products is None else products,
        kashrut_requests=[], kashrut_verified_at=None, payment_info=None,
        offers_delivery=False, delivery_fee=None, free_delivery_above=None, delivery_zones=None, delivery_areas=[],
        by_arrangement=False, has_physical_location=True,
        vegan_scope="unknown", vegetarian_scope="unknown",
    )
    base.update(kw)
    return NS(**base)


def test_bakery_with_nothing_answered_gets_kosher_then_payment():
    assert missing_questions(business()) == ["kosher", "payment"]


def test_fully_answered_bakery_has_no_question():
    b = business(kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"cash": True})
    assert missing_questions(b) == []


def test_order_follows_importance():
    b = business(products=[product(price_min=None, allergens=None)])
    # The filter questions (kosher, allergens) come before prices (15/12).
    assert missing_questions(b) == ["kosher", "allergens", "prices", "payment"]


def test_no_kashrut_certificate_declaration_answers_kosher():
    # MEH-4476: «בלי תעודת כשרות» is her answer; the card must not ask again.
    from datetime import datetime, timezone

    b = business(kashrut_none_declared_at=datetime(2026, 12, 10, tzinfo=timezone.utc))
    assert "kosher" not in missing_questions(b)
    assert "kosher" in missing_questions(business())  # control


def test_asked_counts_answered_and_missing_but_not_dismissed():
    from app.services.customer_questions import asked_questions

    b = business(payment_info={"cash": True})
    asked = asked_questions(b)
    # A bread business: kosher, allergens, vegan, prices, payment (no
    # delivery, not an ingredients/storage category). Payment and vegan are
    # answered, still asked.
    assert asked == ["kosher", "allergens", "vegan", "prices", "payment"]
    assert missing_questions(b) == ["kosher"]
    b.dismissed_hints = ["question:kosher"]
    assert asked_questions(b) == ["allergens", "vegan", "prices", "payment"]
    assert missing_questions(b) == []
    assert asked_questions(business(kind="organizer")) == []


def test_one_product_without_price_is_enough_to_ask():
    b = business(products=[product(), product(price_min=None)], kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"bit": True})
    assert missing_questions(b) == ["prices"]


def test_price_from_variant_or_range_counts():
    b = business(
        products=[product(price_min=None, variants=[NS(price_agorot=3200)]),
                  product(price_min=None, price_range="מ-₪20")],
        kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"bit": True},
    )
    assert missing_questions(b) == []


def test_no_allergens_tick_answers_the_question():
    b = business(products=[product(allergens=None, no_allergens=True)], kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"bit": True})
    assert missing_questions(b) == []


def test_verified_kashrut_answers_kosher():
    b = business(kashrut_verified_at="2026-01-01", payment_info={"bit": True})
    assert "kosher" not in missing_questions(b)


def test_a_lapsed_certificate_is_asked_about_again_until_a_new_one_is_sent():
    """MEH-2572: its badge is off the page, so nothing there answers."""
    lapsed = dict(kashrut_verified_at=utc_now() - timedelta(days=400),
                  kashrut_expires_at=utc_now() - timedelta(days=1))
    old = NS(status="approved", badge_code="rabanut")
    new = NS(status="pending", badge_code="rabanut")
    assert "kosher" in missing_questions(business(**lapsed, kashrut_requests=[old]))
    assert "kosher" not in missing_questions(business(**lapsed, kashrut_requests=[old, new]))
    current = lapsed | {"kashrut_expires_at": utc_now() + timedelta(days=1)}
    assert "kosher" not in missing_questions(business(**current, kashrut_requests=[old]))


def test_cosmetics_never_asked_kosher_or_allergens_but_asked_ingredients():
    b = business(cats=("cosmetics",), products=[product(ingredients=None, allergens=None)])
    assert missing_questions(b) == ["payment", "ingredients"]


def test_no_products_no_product_questions():
    # T8 workshop host: no products at all.
    b = business(products=[])
    assert missing_questions(b) == ["kosher", "payment"]


def test_organizer_is_asked_nothing():
    assert missing_questions(business(kind="organizer")) == []


def test_several_categories_union_without_duplicates():
    b = business(cats=("bread", "dairy"), products=[product(allergens=None, storage_info=None)],
                 kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"bit": True})
    assert missing_questions(b) == ["allergens", "storage"]


def test_empty_payment_info_values_are_unanswered():
    b = business(kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"cash": False, "note": ""})
    assert missing_questions(b) == ["payment"]


def test_ids_are_unique():
    assert len(QUESTION_IDS) == len(set(QUESTION_IDS))


def test_delivering_business_without_fee_is_asked_delivery_cost():
    b = business(kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"methods": ["bit"]}, offers_delivery=True)
    assert missing_questions(b) == ["delivery_fee"]


def test_free_delivery_zero_or_zone_fee_answers_it():
    for kw in (dict(delivery_fee=0), dict(free_delivery_above=200),
               dict(delivery_zones=[{"name": "מרכז", "delivery_fee": 30}]),
               dict(delivery_areas=[NS(delivery_fee=25, free_delivery_above=None, delivery_days=["ראשון"])])):
        b = business(kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"methods": ["bit"]}, offers_delivery=True, **kw)
        assert missing_questions(b) == [], kw


def _answered(**kw):
    """A business with every other question answered."""
    return business(
        kashrut_requests=[NS(status="pending", badge_code="rabbanut")],
        payment_info={"methods": ["bit"]}, delivery_fee=0, **kw)


def test_delivery_day_is_asked_until_every_city_says_when():
    city = lambda **kw: NS(**{"delivery_day": None, "delivery_days": None, "delivery_days_max": None, **kw})
    for areas, missing in (
        ([city()], True),
        # One city with a day does not answer for the next one: the day
        # filter still misses it.
        ([city(delivery_days=["ראשון"]), city()], True),
        ([city(delivery_days=["ראשון"]), city(delivery_day="חמישי")], False),
        ([city(delivery_days_max=4)], False),  # «עד 4 ימים» on the page
    ):
        b = _answered(offers_delivery=True, delivery_areas=areas)
        assert missing_questions(b) == (["delivery_day"] if missing else []), areas


def test_the_business_wide_delivery_time_answers_delivery_day():
    # «עד 4 ימי עסקים» for the whole business is on the page (DeliveryBlock.jsx).
    b = _answered(offers_delivery=True, delivery_areas=[NS(delivery_day=None)], delivery_days_max=4)
    assert missing_questions(b) == []


def test_delivery_day_is_not_asked_where_it_cannot_be_written():
    from app.services.customer_questions import asked_questions

    # Nationwide parcels or no cities yet: no row that could hold a day.
    assert "delivery_day" not in asked_questions(_answered(offers_delivery=True))
    # Cities left over after delivery was turned off.
    off = _answered(offers_delivery=False, delivery_areas=[NS(delivery_day=None)])
    assert "delivery_day" not in asked_questions(off)


def test_pickup_day_is_asked_only_for_pickup_points_with_no_day_and_no_hours():
    from app.services.customer_questions import asked_questions

    def loc(kind="pickup", days=None, hours=None):
        return NS(kind=kind, pickup_days=days, opening_hours=hours)

    for locations, missing in (
        ([loc()], True),
        ([loc(hours="  ")], True),
        ([loc(days=["שישי"]), loc()], True),
        ([loc(days=["שישי"]), loc(hours="Fri 09:00-13:00")], False),
    ):
        b = _answered(locations=locations)
        assert missing_questions(b) == (["pickup_day"] if missing else []), locations
    # A branch is asked by the checklist's «שעות» step, not here.
    assert "pickup_day" not in asked_questions(_answered(locations=[loc(kind="branch")]))
    # «בתיאום מראש» is her answer.
    assert "pickup_day" not in asked_questions(_answered(locations=[loc()], by_arrangement=True))


def test_pickup_only_business_never_asked_delivery_cost():
    b = business(kashrut_requests=[NS(status="pending", badge_code="rabbanut")], payment_info={"methods": ["bit"]}, offers_delivery=False)
    assert "delivery_fee" not in missing_questions(b)


def test_producers_me_exposes_the_missing_questions(client, db):
    """The dashboard list (CustomerQuestions.jsx) reads this field, on GET and after PUT."""
    from tests.conftest import auth_header, make_submit_ready_producer

    producer, user = make_submit_ready_producer(db)
    body = client.get("/producers/me", headers=auth_header(user)).json()
    assert "payment" in body["customer_questions_missing"]
    producer.payment_info = {"methods": ["cash"]}
    db.commit()
    body = client.get("/producers/me", headers=auth_header(user)).json()
    assert "payment" not in body["customer_questions_missing"]
    # Still asked: the «Y» of the card's «X מתוך Y» counts answered ones too.
    assert "payment" in body["customer_questions_asked"]
    res = client.put("/producers/me", json={"payment_info": None}, headers=auth_header(user))
    assert res.status_code == 200, res.text
    assert "payment" in res.json()["customer_questions_missing"]


def test_the_day_questions_close_after_the_owner_writes_the_days(client, db):
    """On the real rows, through GET /producers/me."""
    from app.models.models import DeliveryArea, ProducerLocation
    from tests.conftest import auth_header, make_submit_ready_producer

    producer, user = make_submit_ready_producer(db)
    producer.offers_delivery = True
    area = DeliveryArea(producer_id=producer.id, city="חיפה")
    point = ProducerLocation(producer_id=producer.id, kind="pickup", city="חיפה", address="הנמל 1")
    db.add_all([area, point])
    db.commit()

    def missing():
        body = client.get("/producers/me", headers=auth_header(user)).json()
        return {"delivery_day", "pickup_day"} & set(body["customer_questions_missing"])

    assert missing() == {"delivery_day", "pickup_day"}
    area.delivery_days = ["חמישי"]
    point.pickup_days = ["שישי"]
    db.commit()
    assert missing() == set()


def test_pickup_days_from_the_order_hours_answer_pickup_day(client, db):
    """MEH-4198: the page shows a point the days of its order hours, and the
    editor hides the day boxes then, so asking would be a question she cannot
    close."""
    from datetime import time

    from app.models.models import ProducerLocation
    from app.models.product_orders import ProducerOrderWindow
    from tests.conftest import auth_header, make_submit_ready_producer

    producer, user = make_submit_ready_producer(db)
    db.add(ProducerLocation(producer_id=producer.id, kind="pickup", city="חיפה", address="הנמל 1"))
    db.commit()

    def asked():
        body = client.get("/producers/me", headers=auth_header(user)).json()
        return "pickup_day" in body["customer_questions_missing"]

    assert asked()
    # A delivery window says nothing about pickup.
    window = lambda kind: ProducerOrderWindow(  # noqa: E731
        producer_id=producer.id, weekday=5, start_time=time(9), end_time=time(13), fulfilment=kind)
    db.add(window("delivery"))
    db.commit()
    assert asked()
    db.add(window("pickup"))
    db.commit()
    assert not asked()


def test_rejected_kashrut_or_organic_certificate_does_not_answer_kosher():
    for req in (NS(status="rejected", badge_code="rabbanut"), NS(status="pending", badge_code="organic-certified")):
        assert "kosher" in missing_questions(business(kashrut_requests=[req]))


# --- the monthly email line -------------------------------------------------

def test_email_question_skips_kosher_and_names_the_next_one():
    from app.services.customer_questions import email_question

    assert email_question(business()) == "איך משלמים?"
    assert email_question(business(kashrut_requests=[NS(status="pending", badge_code="r")],
                                   payment_info={"methods": ["bit"]})) is None


def test_email_question_puts_allergens_before_prices_since_15_12():
    # A bakery missing both gets the filter question first, as on the card.
    from app.services.customer_questions import QUESTION_TEXT_HE, email_question

    b = business(products=[product(price_min=None, allergens=None)])
    assert email_question(b) == QUESTION_TEXT_HE["allergens"]


def test_build_email_carries_the_line_only_with_a_question():
    from app.services import page_freshness as pf

    _, with_q = pf.build_email("מאפייה", "https://c", "https://d", question="איך משלמים?")
    _, without = pf.build_email("מאפייה", "https://c", "https://d")
    line = "שאלה שלקוחות שואלים הרבה פעמים עסקים כמו שלכם, ועדיין אין עליה תשובה בחנות שלכם: איך משלמים?"
    assert line in with_q
    assert "שאלה שלקוחות שואלים" not in without


def test_monthly_email_names_the_question_end_to_end(db, monkeypatch):
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).parent))
    from test_page_freshness import NOW, _business
    from app.services import page_freshness as pf

    calls = []
    monkeypatch.setattr(pf, "send_email", lambda to, s, body, **k: calls.append(body))
    monkeypatch.setattr(pf, "freshness_enabled", lambda: True)
    _business(db)
    assert pf.send_freshness_emails(db, now=NOW)["sent"] == 1
    assert "שאלה שלקוחות שואלים הרבה פעמים עסקים כמו שלכם, ועדיין אין עליה תשובה בחנות שלכם: איך משלמים?" in calls[0]


def test_hebrew_question_text_matches_he_json():
    import json
    from pathlib import Path

    from app.services.customer_questions import QUESTION_TEXT_HE

    he = json.loads((Path(__file__).parents[1] / "frontend/messages/he.json").read_text())
    items = {k: v["q"] for k, v in he["dashboard"]["producer"]["questions"]["items"].items() if "q" in v}
    items["payment"] = he["whatsapp"]["question_chips"]["payment_q"]
    assert items == QUESTION_TEXT_HE


def test_allergens_follow_the_page_rule():
    """Same as frontend/lib/allergens.js allergensDeclared: [] or unknown codes
    say nothing; «עלול להכיל» alone says something."""
    ok = dict(kashrut_requests=[NS(status="pending", badge_code="r")], payment_info={"methods": ["bit"]})
    for allergens, may, expect_missing in (([], None, True), (["xyz"], None, True), (None, ["tree_nuts"], False)):
        b = business(products=[product(allergens=allergens, may_contain=may)], **ok)
        assert ("allergens" in missing_questions(b)) is expect_missing, (allergens, may)


def test_dismissed_question_is_left_out_of_card_and_email():
    from app.services.customer_questions import email_question

    b = business(dismissed_hints=["question:payment"])
    assert missing_questions(b) == ["kosher"]
    assert email_question(b) is None
    # A checklist key does not hide a question.
    assert missing_questions(business(dismissed_hints=["checklist:hours"])) == ["kosher", "payment"]


def test_set_dismissed_refuses_unknown_and_required_keys():
    import pytest
    from app.services.dismissed_hints import ALLOWED_HINTS, MAX_DISMISSED, set_dismissed

    b = business(dismissed_hints=[])
    for bad in ("question:nope", "checklist:image", "checklist:contact", ""):
        with pytest.raises(ValueError):
            set_dismissed(b, bad, True)
    assert set_dismissed(b, "question:kosher", True) == ["question:kosher"]
    assert set_dismissed(b, "question:kosher", True) == ["question:kosher"]  # idempotent
    assert set_dismissed(b, "question:kosher", False) == []
    # A retired key still stored is dropped on the next write.
    b.dismissed_hints = ["question:retired"]
    assert set_dismissed(b, "checklist:hours", True) == ["checklist:hours"]
    assert len(ALLOWED_HINTS) <= MAX_DISMISSED


def test_dismiss_endpoint_round_trip(client, db):
    from tests.conftest import auth_header, make_submit_ready_producer

    producer, user = make_submit_ready_producer(db)
    h = auth_header(user)
    assert "payment" in client.get("/producers/me", headers=h).json()["customer_questions_missing"]

    res = client.put("/producers/me/dismissed-hints", json={"key": "question:payment", "dismissed": True}, headers=h)
    assert res.status_code == 200, res.text
    assert res.json()["dismissed_hints"] == ["question:payment"]
    assert "payment" not in res.json()["customer_questions_missing"]
    assert "payment" not in res.json()["customer_questions_asked"]
    body = client.get("/producers/me", headers=h).json()
    assert body["dismissed_hints"] == ["question:payment"]
    assert "payment" not in body["customer_questions_missing"]

    res = client.put("/producers/me/dismissed-hints", json={"key": "question:payment", "dismissed": False}, headers=h)
    assert res.status_code == 200
    assert "payment" in res.json()["customer_questions_missing"]

    res = client.put("/producers/me/dismissed-hints", json={"key": "checklist:image", "dismissed": True}, headers=h)
    assert res.status_code == 422
    db.refresh(producer)
    assert producer.dismissed_hints == []


def test_dismiss_endpoint_needs_a_business_owner(client, db):
    from tests.conftest import auth_header, make_user

    consumer = make_user(db, role="consumer")
    res = client.put("/producers/me/dismissed-hints", json={"key": "question:payment", "dismissed": True},
                     headers=auth_header(consumer))
    assert res.status_code in (401, 403)


# 20/12: «יש משהו טבעוני או צמחוני?»

def _not_veg(**kw):
    return product(**{"is_vegan": False, "is_vegetarian": False, **kw})


def test_bakery_with_no_vegan_or_vegetarian_mark_is_asked_vegan_after_allergens():
    b = business(products=[_not_veg(allergens=None)])
    assert missing_questions(b) == ["kosher", "allergens", "vegan", "payment"]
    assert "vegan" not in missing_questions(business())  # control: one vegetarian product


def test_one_vegan_product_or_a_business_scope_answers_vegan():
    assert "vegan" not in missing_questions(business(products=[_not_veg(), _not_veg(is_vegan=True)]))
    for field in ("vegan_scope", "vegetarian_scope"):
        for value in ("some", "all"):
            b = business(products=[_not_veg()], **{field: value})
            assert "vegan" not in missing_questions(b), (field, value)
    assert "vegan" in missing_questions(business(products=[_not_veg()]))


def test_meat_fish_and_non_food_are_never_asked_vegan():
    for cats in (("meat",), ("fish",), ("meat", "fish"), ("cosmetics",), ("candles",)):
        assert "vegan" not in missing_questions(business(cats=cats, products=[_not_veg()])), cats
    # A butcher that also bakes is asked: the bakery side can be vegetarian.
    assert "vegan" in missing_questions(business(cats=("meat", "bread"), products=[_not_veg()]))
    # meat next to a non-food category: still nothing vegetarian to ask about.
    assert "vegan" not in missing_questions(business(cats=("meat", "candles"), products=[_not_veg()]))
    # Dairy, eggs and honey are vegetarian food.
    assert "vegan" in missing_questions(business(cats=("dairy",), products=[_not_veg()]))


def test_vegan_is_not_asked_without_products():
    from app.services.customer_questions import asked_questions

    assert "vegan" not in asked_questions(business(products=[]))


def test_dismissed_vegan_question_leaves_card_and_is_an_allowed_key():
    from app.services.dismissed_hints import is_allowed_hint

    b = business(products=[_not_veg()])
    b.dismissed_hints = ["question:vegan"]
    assert "vegan" not in missing_questions(b)
    assert is_allowed_hint("question:vegan")


def _with_faqs(*questions, **kw):
    return business(cats=("prepared",), faqs=[NS(question=q) for q in questions], **kw)


def test_her_own_answer_counts_where_words_are_the_answer():
    # MEH-3506 (23/12): she wrote it under «שאלות ותשובות», so the card must
    # not call it missing.
    bare = dict(products=[product(ingredients="", storage_info="")])
    assert {"payment", "ingredients", "storage"} <= set(
        missing_questions(_with_faqs(**bare))
    )
    for question, qid in (
        ("איך משלמים?", "payment"),
        ("אפשר לשלם בביט?", "payment"),
        ("מה הרכיבים של הממרח?", "ingredients"),
        ("ממה זה עשוי?", "ingredients"),
        ("איך מאחסנים, ועד מתי זה טוב?", "storage"),
        ("כמה זמן זה נשמר במקרר?", "storage"),
        ("איך שומרים את המוצר בבית?", "storage"),
        ("איפה כדאי לשמור את הלחם?", "storage"),
        ("מקבלים ביט?", "payment"),
    ):
        left = missing_questions(_with_faqs(question, **bare))
        assert qid not in left, question
        assert len(left) == len(missing_questions(_with_faqs(**bare))) - 1, question


def test_a_question_about_something_else_answers_none_of_the_three():
    bare = dict(products=[product(ingredients="", storage_info="")])
    for question in (
        "יש תשלום על ביטול?",
        "יש תוספת תשלום על אריזת מתנה?",
        "הכשרות נשמרת?",
        "ההזמנה נשמרת לי?",
        "איך אתם שומרים על טריות במשלוח?",
        "אפשר לשמור לי שתי חלות?",
    ):
        assert missing_questions(_with_faqs(question, **bare)) == missing_questions(
            _with_faqs(**bare)
        ), question


def test_her_own_answer_does_not_replace_a_field_a_filter_reads():
    b = _with_faqs(
        "זה כשר?",
        "יש בזה גלוטן או אגוזים?",
        "כמה זה עולה?",
        "כמה עולה משלוח?",
        "אתם שומרים שבת?",
        products=[product(price_min=None, allergens=None)],
        offers_delivery=True,
    )
    assert missing_questions(b) == [
        "kosher",
        "allergens",
        "prices",
        "delivery_fee",
        "payment",
    ]


def test_her_own_answer_is_read_from_the_db_when_not_attached(db):
    from app.models.producer_faqs import ProducerFaq
    from conftest import make_producer

    p = make_producer(db, name="מאפיית תשובות")
    assert "payment" in missing_questions(p)
    db.add(
        ProducerFaq(producer_id=p.id, question="איך משלמים?", answer="בביט או במזומן")
    )
    db.commit()
    db.refresh(p)
    assert "payment" not in missing_questions(p)
