"""Owner MCP: product sections and order, hand-over times and holiday hours
(refs MEH-2109).

Through the dashboard's own saves: nothing vanishes because an app forgot it,
a yes is good for what she saw, and only her own rows are reached.
"""

import uuid
from datetime import date

import pytest
from app.models import Producer, Product, ProducerLocation
from app.models.product_orders import ProducerOrderWindow
from app.services import approved_edit_moderation, holiday_hours
from app.utils.weekdays import DAY_KEYS
from _test_meh3263_order_route__common import Shop
from test_meh2109_owner_mcp_product_setup import _do, setup  # noqa: F401
from test_owner_mcp_orders import _error, _ok, flag_on  # noqa: F401


@pytest.fixture
def s(setup, monkeypatch):  # noqa: F811
    setup.verdict = "APPROVED"
    monkeypatch.setattr(
        approved_edit_moderation, "moderate", lambda *_a, **_k: setup.verdict
    )
    producer = setup.shop.producer
    setup.db.query(Product).filter_by(producer_id=producer.id).delete()
    rows = [
        Product(producer_id=producer.id, name=name, position=i, price_min=10)
        for i, name in enumerate(("חלה", "עוגה", "ריבה"))
    ]
    setup.db.add_all(rows)
    producer.product_groups = [
        {"id": "b", "name": "לחמים"},
        {"id": "c", "name": "עוגות"},
    ]
    rows[0].group_id = "b"
    setup.db.commit()
    setup.ids = [str(r.id) for r in rows]
    return setup


def _saved(s):
    s.db.expire_all()
    return s.db.get(Producer, s.shop.producer.id)


def _yes(s, tool, args):
    """The confirm call of a fresh preview, not sent yet."""
    token = _ok(s.call(tool, args))["confirm_token"]
    return {**args, "confirm": True, "confirm_token": token}


# --- sections

BREADS, CAKES = (
    {"section_id": "b", "name": "לחמים"},
    {"section_id": "c", "name": "עוגות"},
)


def test_sections_are_listed_with_their_products(s):
    out = _ok(s.call("list_my_sections", {}))
    assert [x["name"] for x in out["sections"]] == ["לחמים", "עוגות"]
    assert [p["name"] for p in out["sections"][0]["products"]] == ["חלה"]
    assert [p["name"] for p in out["in_no_section"]] == ["עוגה", "ריבה"]


def test_a_section_is_added_renamed_moved_and_timed(s):
    morning = {"served_from": "07:00", "served_until": "12:00"}
    args = {
        "sections": [CAKES, {**BREADS, "name": "מאפים", **morning}, {"name": "ריבות"}]
    }
    done = _ok(s.call("save_sections", _yes(s, "save_sections", args)))
    assert [x["name"] for x in done["sections"]] == ["עוגות", "מאפים", "ריבות"]
    groups = _saved(s).product_groups
    assert groups[1] == {
        "id": "b",
        "name": "מאפים",
        "hours": {"start": "07:00", "end": "12:00"},
    }
    # Hours left out stay; all_day takes them off.
    keep = [{"section_id": g["id"], "name": g["name"]} for g in groups]
    preview, _ = _do(s, "save_sections", {"sections": keep[::-1]})
    assert preview["after"]["sections"][1]["served_from"] == "07:00"
    keep[1]["all_day"] = True
    _do(s, "save_sections", {"sections": keep})
    assert "hours" not in _saved(s).product_groups[1]


def test_a_forgotten_section_is_refused_and_a_named_one_goes(s):
    assert '\\"עוגות\\"' in _error(s.call("save_sections", {"sections": [BREADS]}))
    args = {"sections": [CAKES], "remove": ["b"]}
    preview = _ok(s.call("save_sections", args))
    assert "stay on the page" in preview["effect"]
    _ok(s.call("save_sections", _yes(s, "save_sections", args)))
    assert [g["id"] for g in _saved(s).product_groups] == ["c"]
    assert s.db.get(Product, uuid.UUID(s.ids[0])).group_id is None


@pytest.mark.parametrize(
    "args",
    [
        {"sections": [BREADS, CAKES]},
        {"sections": "all"},
        {"sections": [BREADS, CAKES, {"name": "לחמים"}]},
        {"sections": [BREADS, CAKES, {"section_id": "z", "name": "זר"}]},
        {"sections": [BREADS, CAKES], "remove": ["b"]},
        {"sections": [BREADS, {**CAKES, "served_from": "9"}]},
        {"sections": [BREADS, {**CAKES, "served_from": "09:00", "all_day": True}]},
        {"sections": [BREADS, {**CAKES, "color": "red"}]},
    ],
)
def test_a_wrong_section_list_is_refused(s, args):
    assert _error(s.call("save_sections", args))
    assert len(_saved(s).product_groups) == 2


def test_a_rejected_name_and_a_list_changed_meanwhile_are_not_saved(s):
    args = {"sections": [BREADS, CAKES, {"name": "ריבות"}]}
    sent = _yes(s, "save_sections", args)
    s.verdict = "REJECTED"
    assert _error(s.call("save_sections", sent))
    s.verdict = "APPROVED"
    s.shop.producer.product_groups = [
        {"id": "b", "name": "לחמים"},
        {"id": "c", "name": "עוגיות"},
    ]
    s.db.commit()
    assert "does not match" in _error(s.call("save_sections", sent))
    assert len(_saved(s).product_groups) == 2


# --- arrange_products


def test_products_move_to_a_section_and_out_of_it(s):
    preview, done = _do(
        s, "arrange_products", {"product_ids": s.ids[:2], "section_id": "c"}
    )
    assert [p["section"] for p in preview["before"]["products"]] == ["לחמים", None]
    assert [p["section"] for p in done["products"]] == ["עוגות", "עוגות"]
    _do(s, "arrange_products", {"product_ids": s.ids[:1], "no_section": True})
    s.db.expire_all()
    held = [s.db.get(Product, uuid.UUID(i)).group_id for i in s.ids]
    assert held == [None, "c", None]


def test_products_go_first_and_the_rest_keep_their_order(s):
    _, done = _do(s, "arrange_products", {"product_ids": [s.ids[2]], "to_top": True})
    assert done["order"] == ["חלה", "ריבה", "עוגה"]  # the bread's section is first
    s.db.expire_all()
    assert [s.db.get(Product, uuid.UUID(i)).position for i in s.ids] == [1, 2, 0]


def test_first_means_first_in_its_own_section(s):
    """The page goes section by section, the products in none last."""
    args = {"product_ids": [s.ids[2], s.ids[1]], "to_top": True}
    preview, done = _do(s, "arrange_products", args)
    assert preview["before"]["order"] == ["חלה", "עוגה", "ריבה"]
    assert preview["after"]["order"] == done["order"] == ["חלה", "ריבה", "עוגה"]
    assert "in its own section" in preview["effect"]


def test_until_she_sets_an_order_photos_come_first(s):
    rows = [s.db.get(Product, uuid.UUID(i)) for i in s.ids]
    for row in rows:
        row.position = row.group_id = None
    rows[2].image_url = "https://res.cloudinary.com/x/image/upload/a.jpg"
    s.db.commit()
    preview = _ok(
        s.call("arrange_products", {"product_ids": [s.ids[1]], "to_top": True})
    )
    assert preview["before"]["order"] == ["ריבה", "חלה", "עוגה"]
    assert preview["after"]["order"] == ["עוגה", "ריבה", "חלה"]


def test_the_serving_hours_of_a_section_are_told_and_bound(s):
    producer = s.shop.producer
    morning = {"start": "07:00", "end": "12:00"}
    producer.product_groups = [
        {"id": "b", "name": "לחמים"},
        {"id": "c", "name": "עוגות", "hours": morning},
    ]
    s.db.commit()
    args = {"product_ids": s.ids[:1], "section_id": "c"}
    sent = _yes(s, "arrange_products", args)
    assert "07:00 to 12:00" in _ok(s.call("arrange_products", args))["effect"]
    producer.product_groups = [
        {"id": "b", "name": "לחמים"},
        {"id": "c", "name": "עוגות", "hours": {**morning, "end": "10:00"}},
    ]
    s.db.commit()
    assert "does not match" in _error(s.call("arrange_products", sent))
    _do(s, "arrange_products", args)
    out = _ok(s.call("arrange_products", {**args, "section_id": "b"}))
    assert "no longer limit" in out["effect"]
    gone = _ok(s.call("save_sections", {"sections": [BREADS], "remove": ["c"]}))
    assert "serving hours of \"עוגות\"" in gone["effect"]


def test_a_product_added_after_the_preview_needs_a_new_yes(s):
    sent = _yes(s, "arrange_products", {"product_ids": [s.ids[2]], "to_top": True})
    s.db.add(Product(producer_id=s.shop.producer.id, name="עוגיות", price_min=5))
    s.db.commit()
    assert "does not match" in _error(s.call("arrange_products", sent))


def test_a_wrong_move_is_refused(s):
    other = Shop(s.db).producer
    theirs = s.db.query(Product).filter_by(producer_id=other.id).first()
    mine = s.ids[0]
    for args in (
        {"product_ids": [mine]},
        {"product_ids": [mine], "section_id": "c", "to_top": True},
        {"product_ids": [mine], "section_id": "z"},
        {"product_ids": [mine], "section_id": "b"},
        {"product_ids": [mine], "to_top": True},
        {"product_ids": [mine, mine], "section_id": "c"},
        {"product_ids": [], "to_top": True},
        {"product_ids": [str(theirs.id)], "section_id": "c"},
    ):
        assert _error(s.call("arrange_products", args)), args


# --- hand-over times

SUNDAY = {"day": "sunday", "start": "09:00", "end": "12:00", "fulfilment": "pickup"}


def _point(s, producer_id, kind="pickup"):
    row = ProducerLocation(
        producer_id=producer_id, kind=kind, label="הדוכן", city="חיפה"
    )
    s.db.add(row)
    s.db.commit()
    return str(row.id)


def _windows_of(s):
    s.db.expire_all()
    return (
        s.db.query(ProducerOrderWindow)
        .filter_by(producer_id=s.shop.producer.id)
        .order_by(ProducerOrderWindow.weekday)
        .all()
    )


def test_the_week_is_replaced_and_read_back(s):
    point = _point(s, s.shop.producer.id)
    friday = {**SUNDAY, "day": "friday", "location_id": point}
    preview, done = _do(s, "set_order_times", {"times": [friday, SUNDAY]})
    assert [t["day"] for t in done["times"]] == ["sunday", "friday"]
    read = _ok(s.call("get_order_settings", {}))
    assert read["hand_over_times"][1]["location_id"] == point
    assert point in [p["location_id"] for p in read["pickup_points"]]
    # What was read can be sent back as it is, minus one.
    keep = [{k: v for k, v in t.items() if v} for t in read["hand_over_times"][:1]]
    preview, _ = _do(s, "set_order_times", {"times": keep})
    assert preview["effect"].startswith("1 of the times")
    assert [w.weekday for w in _windows_of(s)] == [0]
    empty = _ok(s.call("set_order_times", {"times": []}))
    assert "no weekly times left" in empty["effect"]


def test_a_place_that_leaves_the_shared_times_is_named(s):
    """Nothing is removed, and still this point loses the shared Sunday."""
    point = _point(s, s.shop.producer.id)
    _do(s, "set_order_times", {"times": [SUNDAY]})
    friday = {**SUNDAY, "day": "friday", "location_id": point}
    out = _ok(s.call("set_order_times", {"times": [SUNDAY, friday]}))
    assert "\"הדוכן, חיפה\" will have only the times set for it" in out["effect"]
    assert "gone" not in out["effect"]


def test_the_delivery_days_the_page_will_show_are_told(s):
    producer = s.shop.producer
    producer.offers_delivery = True
    producer.delivery_zones = [
        {"name": "צפון", "cities": ["חיפה"], "delivery_days": ["שני"]}
    ]
    s.db.commit()
    zone = {**SUNDAY, "fulfilment": "delivery", "zone_name": "צפון"}
    preview, _ = _do(s, "set_order_times", {"times": [zone]})
    assert "delivery days for \"צפון\": ראשון." in preview["effect"]
    assert _saved(s).delivery_zones[0]["delivery_days"] == ["ראשון"]


def test_a_wrong_week_is_refused(s):
    _do(s, "set_order_times", {"times": [SUNDAY]})
    other = _point(s, Shop(s.db).producer.id)
    branch = _point(s, s.shop.producer.id, kind="branch")
    for times in (
        [SUNDAY],
        "sunday",
        [{**SUNDAY, "day": "Sunday"}],
        [{**SUNDAY, "end": "08:00"}],
        [SUNDAY, {**SUNDAY, "start": "11:00", "end": "13:00"}],
        [{**SUNDAY, "location_id": other}],
        [{**SUNDAY, "location_id": branch}],
        [{**SUNDAY, "fulfilment": "delivery", "zone_name": "אזור זר"}],
        [{**SUNDAY, "note": "x"}],
    ):
        assert _error(s.call("set_order_times", {"times": times})), times
    assert len(_windows_of(s)) == 1


def test_times_changed_meanwhile_need_a_new_yes(s):
    sent = _yes(s, "set_order_times", {"times": [SUNDAY]})
    for row in _windows_of(s):
        s.db.delete(row)
    s.db.commit()
    assert "does not match" in _error(s.call("set_order_times", sent))


# --- holiday hours


@pytest.fixture
def pesach(s, monkeypatch):
    """A day on which the Pesach question is open, and hours on every day."""
    season = next(
        x for x in holiday_hours.seasons_around(date(2027, 4, 1)) if x.name == "pesach"
    )
    today = next(
        d
        for d in (
            date.fromordinal(season.days[0].day.toordinal() - n) for n in range(40)
        )
        if season.asks_on(d)
    )
    monkeypatch.setattr(holiday_hours, "israel_today", lambda: today)
    s.shop.producer.kind = "producer"
    s.shop.producer.special_hours = None
    s.shop.producer.order_window = {
        day: [{"open": "09:00", "close": "17:00"}] for day in DAY_KEYS
    }
    s.db.commit()
    return s


@pytest.mark.parametrize(("choice", "ranges"), [("as_usual", 1), ("closed", 0)])
def test_the_holiday_days_are_answered_once(pesach, choice, ranges):
    s = pesach
    days = _ok(s.call("get_my_page", {}))["holiday_days_not_set"]
    assert {d["holiday"] for d in days} <= set(holiday_hours.HOLIDAY_NAMES.values())
    preview = _ok(s.call("answer_holiday_hours", {"choice": choice}))
    assert {len(d["ranges"]) for d in preview["after"]["days"]} == {ranges}
    sent = _yes(s, "answer_holiday_hours", {"choice": choice})
    done = _ok(s.call("answer_holiday_hours", sent))
    assert done["days_set"] == len(days)
    saved = _saved(s).special_hours
    assert {len(saved[d["date"]]["ranges"]) for d in days} == {ranges}
    assert _ok(s.call("get_my_page", {})).get("holiday_days_not_set") in ([], None)
    assert "No coming holiday" in _error(s.call("answer_holiday_hours", sent))


def test_an_as_usual_date_sent_back_as_it_is_stays_as_usual(pesach):
    s = pesach
    sent = _yes(s, "answer_holiday_hours", {"choice": "as_usual"})
    _ok(s.call("answer_holiday_hours", sent))
    dates = _ok(s.call("get_my_page", {}))["special_hours"]
    sent = [{k: v for k, v in d.items() if v} for d in dates]
    first = {"date": sent[0]["date"], "ranges": [{"open": "10:00", "close": "11:00"}]}
    _do(s, "update_page_details", {"special_hours": [first, *sent[1:]]})
    saved = _saved(s).special_hours
    assert [bool(saved[d["date"]].get("as_usual")) for d in sent] == [
        False,
        *[True] * (len(sent) - 1),
    ]


def test_hours_changed_after_the_preview_need_a_new_yes(pesach):
    s = pesach
    sent = _yes(s, "answer_holiday_hours", {"choice": "as_usual"})
    week = dict(s.shop.producer.order_window)
    s.shop.producer.order_window = {
        d: [{"open": "10:00", "close": "11:00"}] for d in week
    }
    s.db.commit()
    assert "does not match" in _error(s.call("answer_holiday_hours", sent))
    assert _error(s.call("answer_holiday_hours", {"choice": "maybe"}))


def test_out_of_season_there_is_nothing_to_answer(s, monkeypatch):
    monkeypatch.setattr(holiday_hours, "current_season", lambda _today: None)
    refused = _error(s.call("answer_holiday_hours", {"choice": "closed"}))
    assert "No coming holiday" in refused


def test_an_organizer_has_no_holiday_hours_to_answer(pesach):
    pesach.shop.producer.kind = "organizer"
    pesach.db.commit()
    assert _error(pesach.call("answer_holiday_hours", {"choice": "closed"}))
    assert _saved(pesach).special_hours is None
