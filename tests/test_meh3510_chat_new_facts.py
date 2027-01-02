"""MEH-3510 — what the business-page chat learned after MEH-3481: several
delivery days per city and zones (MEH-3484), the next delivery date computed on
the server (MEH-3485, never by the model), product groups (MEH-3055), the
price unit in the page's words («למארז»), and the business's public events,
workshops and open group buys.

`next_delivery` is checked against frontend/lib/next-delivery.js's rule with
the clock frozen; activities go through the site's own «public» queries, so a
hidden one stays out.
"""

import json
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

from conftest import make_producer, make_user

from app.models import Event, Experience, Product
from app.models.catalog import DeliveryArea, ProductVariant
from app.models.events import GroupBuy
from app.services import chat_business_context as ctx
from app.services import chat_business_extras as extras
from app.services.product_order_slots import ClosedDays
from app.utils.clock import ISRAEL_TZ, israel_today


def _at(weekday_sun0, hour, minute=0):
    # 2026-11-22 is a Sunday.
    return datetime(2026, 11, 22 + weekday_sun0, hour, minute, tzinfo=ISRAEL_TZ)


TUESDAY_ORDERS = {"tuesday": [{"open": "08:00", "close": "18:00"}]}


# ---------- next delivery: the business page's rule, one copy of it ----------


def _area(days, cutoff=(None, None)):
    return SimpleNamespace(
        delivery_days=days, order_cutoff_day=cutoff[0], order_cutoff_time=cutoff[1]
    )


OPEN = ClosedDays()


def test_the_business_window_closes_the_day():
    days = _area(["שלישי", "חמישי"])
    before = extras.next_delivery(days, TUESDAY_ORDERS, OPEN, _at(2, 17, 59))
    assert before == {"date": "2026-11-24", "day": "שלישי"}
    after = extras.next_delivery(days, TUESDAY_ORDERS, OPEN, _at(2, 18, 0))
    assert after == {"date": "2026-12-01", "day": "שלישי"}


def test_the_areas_own_deadline_wins_over_the_business_window():
    area = _area(["חמישי"], ("ראשון", "12:00"))
    got = extras.next_delivery(area, TUESDAY_ORDERS, OPEN, _at(0, 13))
    assert got == {"date": "2026-12-03", "day": "חמישי"}


def test_a_holiday_and_a_closed_date_are_never_named():
    # Monday 21/9/2026 is Yom Kippur; the owner closed Monday 28/9.
    now = datetime(2026, 9, 20, 10, 0, tzinfo=ISRAEL_TZ)
    closed = ClosedDays(dates=frozenset({date(2026, 9, 28)}))
    got = extras.next_delivery(_area(["שני"]), None, closed, now)
    assert got == {"date": "2026-10-05", "day": "שני"}


def test_an_open_ended_vacation_or_no_day_gives_no_date():
    away = ClosedDays(open_ended=True)
    assert extras.next_delivery(_area(["רביעי"]), None, away, _at(0, 10)) is None
    assert extras.next_delivery(_area([]), None, OPEN, _at(0, 10)) is None


# ---------- facts ----------


def _business(db, **extra):
    p = make_producer(db, name="מאפיית הדגמה", city="חיפה")
    for k, v in extra.items():
        setattr(p, k, v)
    db.add(
        DeliveryArea(
            producer_id=p.id,
            city="קריית ביאליק",
            delivery_day="ראשון",
            delivery_days=["ראשון", "רביעי"],
            zone_name="הקריות",
            free_delivery_above=250,
        )
    )
    db.commit()
    db.refresh(p)
    return p


def test_a_multi_day_city_carries_all_days_zone_and_the_next_date(db):
    p = _business(db)
    area = next(
        a
        for a in ctx.facts(p, "מתי משלוח?", now=_at(0, 10))["delivery"]["areas"]
        if a["city"] == "קריית ביאליק"
    )
    assert area["days"] == ["ראשון", "רביעי"]
    assert area["zone"] == "הקריות"
    assert area["free_above"] == "250 ₪"
    assert area["next_delivery"] == {"date": "2026-11-25", "day": "רביעי"}


def test_on_vacation_the_next_date_is_after_it_as_on_the_page(db):
    p = _business(db, availability_state="on_vacation", vacation_until=None)
    areas = ctx.facts(p, "מתי משלוח?", now=_at(0, 10))["delivery"]["areas"]
    assert areas and all(a["next_delivery"] is None for a in areas)
    p.vacation_until = date(2026, 11, 26)
    areas = ctx.facts(p, "מתי משלוח?", now=_at(0, 10))["delivery"]["areas"]
    assert [a["next_delivery"]["date"] for a in areas] == ["2026-11-29"]


def test_the_price_unit_is_the_page_word_and_the_group_is_named(db):
    p = make_producer(db, name="מאפיית הדגמה")
    p.product_groups = [{"id": "g1", "name": "עוגות"}]
    db.add_all(
        [
            Product(
                producer_id=p.id,
                name="מארז עוגיות",
                price_min=60,
                price_unit="pack",
                group_id="g1",
            ),
            Product(producer_id=p.id, name="לחם", price_min=20, price_unit="kg"),
        ]
    )
    db.commit()
    db.refresh(p)
    items = {i["name"]: i for i in ctx.facts(p, "מה יש?")["products"]}
    assert items["מארז עוגיות"]["per"] == "למארז"
    assert items["מארז עוגיות"]["group"] == "עוגות"
    assert items["לחם"]["per"] == "לק״ג" and "group" not in items["לחם"]


def test_a_product_sold_in_sizes_reaches_the_chat_with_every_size(db):
    """24/12/2026, live: a box at 55 and a bigger one at 75. The chat was given
    «55» and no sizes, so it could only answer that the product costs 55."""
    p = make_producer(db, name="מאפיית הדגמה")
    box = Product(producer_id=p.id, name="חיתוכיות", price_min=55, price_unit="unit")
    box.variants = [
        ProductVariant(name="קופסה 6-8 יחידות", price_agorot=5500, position=0),
        ProductVariant(name="קופסה 10-12 יחידות", price_agorot=7500, position=1),
        ProductVariant(name="מגש", price_agorot=None, position=2, in_stock=False),
    ]
    db.add_all([box, Product(producer_id=p.id, name="לחם", price_min=20)])
    db.commit()
    db.refresh(p)
    items = {i["name"]: i for i in ctx.facts(p, "מה יש?")["products"]}
    assert items["חיתוכיות"]["price"] == "55.00 ₪ עד 75.00 ₪"
    assert items["חיתוכיות"]["sizes_or_flavours"] == [
        {"name": "קופסה 6-8 יחידות", "price": "55.00 ₪"},
        {"name": "קופסה 10-12 יחידות", "price": "75.00 ₪"},
        {"name": "מגש", "sold_out": True},
    ]
    assert items["לחם"]["price"] == "20.00 ₪"
    assert "sizes_or_flavours" not in items["לחם"]


def test_a_size_with_no_price_makes_the_price_a_from_price(db):
    p = make_producer(db, name="מאפיית הדגמה")
    box = Product(producer_id=p.id, name="מארז")
    box.variants = [
        ProductVariant(name="קטן", price_agorot=5500, position=0),
        ProductVariant(name="גדול", position=1),
    ]
    db.add(box)
    db.commit()
    db.refresh(p)
    [item] = ctx.facts(p, "מה יש?")["products"]
    assert item["price"] == "החל מ-55.00 ₪"


# ---------- activities ----------


def _host(db, producer):
    host = make_user(db, email=f"host-{uuid4().hex[:8]}@example.com")
    host.producer_id = producer.id
    db.commit()
    return host


def _experience(db, host, **extra):
    fields = {
        "title": "סדנת מחמצת",
        "description": "סדנה מעשית של שלוש שעות, מהתחלה ועד הסוף.",
        "category": "בישול",
        "host_user_id": host.id,
        "event_date": israel_today() + timedelta(days=7),
        "location_type": "home",
        "city": "חיפה",
        "max_participants": 10,
        "price_per_person": Decimal(150),
        "status": "approved",
        "moderation_status": "APPROVED",
        **extra,
    }
    db.add(Experience(**fields))


def _group_buy(db, producer, title, **extra):
    fields = {
        "producer_id": producer.id,
        "title": title,
        "product_name": "קמח מלא",
        "price_per_unit_regular": 120,
        "price_per_unit_group": 90,
        "min_participants": 5,
        "deadline": datetime.now(UTC) + timedelta(days=3),
        "status": "open",
        **extra,
    }
    db.add(GroupBuy(**fields))


def test_public_activities_reach_the_chat_and_hidden_ones_do_not(db):
    p = make_producer(db, name="מאפיית הדגמה")
    host = _host(db, p)
    future = israel_today() + timedelta(days=10)
    db.add_all(
        [
            Event(
                producer_id=p.id,
                title="שוק איכרים",
                event_date=future,
                price=0,
                category="שוק",
            ),
            Event(
                producer_id=p.id,
                title="אירוע שבוטל",
                event_date=future,
                is_active=False,
                category="שוק",
            ),
            Event(
                producer_id=p.id,
                title="אירוע שעבר",
                event_date=israel_today() - timedelta(days=1),
                category="שוק",
            ),
        ]
    )
    _experience(db, host)
    _experience(db, host, title="סדנה שממתינה", status="pending")
    _experience(
        db,
        host,
        title="סדנה כל שישי",
        event_date=israel_today() - timedelta(days=30),
        is_recurring=True,
        recurring_schedule="כל שישי 9:00-12:00",
    )
    _group_buy(db, p, "רכש קמח")
    _group_buy(db, p, "רכש שנסגר", status="fulfilled")
    _group_buy(
        db,
        p,
        "רכש שעבר זמנו",
        deadline=datetime.now(UTC) - timedelta(hours=1),
    )
    db.commit()
    db.refresh(p)

    got = ctx.facts(p, "יש סדנאות?")["activities"]
    assert [e["title"] for e in got["events"]] == ["שוק איכרים"]
    assert got["events"][0]["price"] == "חינם"
    workshops = {w["title"]: w for w in got["workshops_and_experiences"]}
    assert set(workshops) == {"סדנת מחמצת", "סדנה כל שישי"}
    assert workshops["סדנת מחמצת"]["price_per_person"] == "150 ₪"
    assert workshops["סדנה כל שישי"]["recurring"] == "כל שישי 9:00-12:00"
    assert workshops["סדנה כל שישי"]["date"] is None
    assert [g["title"] for g in got["open_group_buys"]] == ["רכש קמח"]


def test_the_chat_offers_only_what_still_has_room(db):
    """MEH-4467: it recommended a group buy nobody could join, and an event
    or a workshop with no word that it was full."""
    p = make_producer(db, name="מאפיית הדגמה")
    host = _host(db, p)
    day = israel_today() + timedelta(days=10)
    market = {"producer_id": p.id, "event_date": day, "category": "שוק"}
    db.add_all(
        [
            Event(title="מלא", max_participants=5, participants_count=5, **market),
            Event(title="בלי הגבלה", **market),
            Event(
                title="הרשמה בטלפון",
                max_participants=5,
                registration_method="phone",
                **market,
            ),
        ]
    )
    _experience(db, host, participants_count=7)
    dates = [
        {"date": day.isoformat(), "time": "18:00", "participants_count": taken}
        for taken in (10,)
    ]
    _experience(db, host, title="עם מועדים", is_recurring=True, sessions=dates)
    _group_buy(db, p, "אפשר להצטרף", max_participants=8)
    _group_buy(db, p, "ההצטרפות נסגרה", joins_closed_at=datetime.now(UTC))
    _group_buy(db, p, "מלאה", max_participants=8, outside_participants=8)
    db.commit()
    db.refresh(p)

    got = ctx.facts(p, "מה יש אצלכם?")["activities"]
    assert {e["title"]: e.get("places_left") for e in got["events"]} == {
        "מלא": 0,
        "בלי הגבלה": None,
        "הרשמה בטלפון": None,
    }
    workshops = {w["title"]: w for w in got["workshops_and_experiences"]}
    assert workshops["סדנת מחמצת"]["places_left"] == 3
    assert "places_left" not in workshops["עם מועדים"]
    assert [d["spots_left"] for d in workshops["עם מועדים"]["dates"]] == [0]
    assert [g["title"] for g in got["open_group_buys"]] == ["אפשר להצטרף"]


def test_another_business_activities_stay_out_and_none_is_null(db):
    mine = make_producer(db, name="מאפיית הדגמה")
    other = make_producer(db, name="חוות אחרת")
    db.add(
        Event(
            producer_id=other.id,
            title="שוק של מישהו אחר",
            event_date=date(2099, 1, 1),
            category="שוק",
        )
    )
    db.commit()
    db.refresh(mine)
    assert ctx.facts(mine, "יש אירועים?")["activities"] is None


def test_the_preamble_says_the_dates_are_computed_and_reviews_are_opinions():
    assert "next_delivery" in ctx.PREAMBLE
    assert "activities" in ctx.PREAMBLE
    assert "reviews" in ctx.PREAMBLE
    assert "לקוחות כתבו ש" in ctx.PREAMBLE
    assert "אל תציגי ביקורת כעובדה" in ctx.PREAMBLE


def test_the_order_cutoff_moves_the_next_delivery_through_facts(db):
    p = _business(db, order_window=TUESDAY_ORDERS)

    def wednesday_after(now):
        areas = ctx.facts(p, "מתי משלוח?", now=now)["delivery"]["areas"]
        return next(a for a in areas if a["city"] == "קריית ביאליק")["next_delivery"]

    assert wednesday_after(_at(2, 17, 59)) == {"date": "2026-11-25", "day": "רביעי"}
    assert wednesday_after(_at(2, 18, 0)) == {"date": "2026-12-02", "day": "רביעי"}


def test_a_producer_without_a_db_session_gives_no_activities_or_reviews():
    bare = SimpleNamespace(id=uuid4())
    assert extras.activities(bare) is None
    assert extras.reviews(bare) is None
    area = SimpleNamespace(
        city="חיפה", delivery_day="שני", min_order=None, delivery_fee=None
    )
    producer = SimpleNamespace(
        offers_delivery=True,
        delivery_nationwide=False,
        delivery_excluded_cities=None,
        delivery_areas=[area],
        delivery_fee=None,
        free_delivery_above=None,
        special_hours=None,
        opening_date=None,
        availability_state="accepting_orders",
        vacation_until=None,
    )
    got = ctx._delivery(producer, _at(0, 10))["areas"][0]
    assert got["zone"] is None and got["free_above"] is None
    assert got["next_delivery"] == {"date": "2026-11-23", "day": "שני"}


def test_a_group_buy_deadline_is_the_israel_date(db):
    p = make_producer(db, name="מאפיית הדגמה")
    late = datetime.combine(israel_today() + timedelta(days=3), time(0, 30), ISRAEL_TZ)
    late = late.astimezone(UTC)  # half past midnight in Israel is the day before in UTC
    _group_buy(db, p, "קמח בקבוצה", deadline=late.replace(tzinfo=None))
    db.commit()
    buys = extras.activities(p)["open_group_buys"]
    assert buys[0]["until"] == late.astimezone(ISRAEL_TZ).date().isoformat()
    assert buys[0]["until"] != late.date().isoformat()


# ---------- reviews ----------


def test_the_reviews_the_page_shows_without_names_and_hidden_ones_out(db):
    from app.models.engagement import ProducerReview

    p = make_producer(db, name="מאפיית הדגמה")
    writer = make_user(db, email=f"r-{uuid4().hex[:8]}@example.com", name="שם המבקרת")
    hider = make_user(db, email=f"h-{uuid4().hex[:8]}@example.com")
    db.add_all(
        [
            ProducerReview(
                producer_id=p.id,
                user_id=writer.id,
                stars=5,
                body="הלחם הכי טרי שיש",
                reply="תודה רבה!",
            ),
            ProducerReview(
                producer_id=p.id,
                user_id=hider.id,
                stars=1,
                body="ביקורת מוסתרת",
                is_hidden=True,
            ),
        ]
    )
    p.avg_rating, p.reviews_count = 5.0, 1
    db.commit()
    db.refresh(p)
    got = ctx.facts(p, "מה אומרים על הלחם?")
    assert got["reviews"] == [
        {"stars": 5, "text": "הלחם הכי טרי שיש", "business_reply": "תודה רבה!"}
    ]
    assert got["rating"] == {"average": 5.0, "count": 1}
    assert "שם המבקרת" not in json.dumps(got, ensure_ascii=False)


def test_no_reviews_is_null(db):
    p = make_producer(db, name="מאפיית הדגמה")
    got = ctx.facts(p, "ביקורות?")
    assert got["reviews"] is None and got["rating"] is None
