"""MEH-4475 — «פתוח בשבת».

?open_saturday=true keeps a business whose own hours, a location's hours or
its order window give a time on Saturday. No hours = no match; «שבת סגור»
(a day with no time) = no match. The list row carries the same answer as
`open_saturday`, which the chip counts.
"""

import pytest

from app.models.catalog import ProducerLocation
from app.services.mcp_directory import ToolInputError, search_businesses
from app.services.open_saturday import hours_open_saturday
from tests.conftest import make_producer


def _biz(db, name, hours=None, window=None):
    p = make_producer(db, name=name)
    p.opening_hours = hours
    p.order_window = window
    db.commit()
    return p


def _names(client, **params):
    r = client.get("/producers", params=params)
    assert r.status_code == 200, r.text
    return sorted(p["name"] for p in r.json()), r


# One corpus, run through the Python rule (the card's flag) AND the SQL rule
# (the filter): the two must agree on every line, or the chip would count a
# business the filter then drops (review of MEH-4475).
NBSP = "\u00a0"
CORPUS = [
    # (hours text, open on Saturday?)
    ("Sun-Thu 09:00-18:00, Sat 10:00-14:00", True),  # the editor's own format
    ("Sun-Sat 08:00-16:00", True),  # a range ending on Saturday
    ("Saturdays 10:00-13:00", True),  # the plural (review 8/12)
    ("Sat,10:00-13:00", True),  # a comma as the gap
    ("Sat/ 10:00", True),  # a slash as the gap
    ("Fri-Sat 09:00-13:00", True),
    ("Saturday: 20:00-23:00", True),
    ("Sat. 10:00-12:00", True),
    (f"Sat{NBSP}10:00-14:00", True),  # a no-break space, as pasted text has
    ("ראשון-שבת 09:00-18:00", True),  # older Hebrew rows
    ("שבת: 21:00-23:30", True),
    (f"שבת{NBSP}10:00", True),
    ("בשבת 10:00-13:00", True),
    ("ו' 06:30-13:00, ש' 09:00-12:00", True),  # day letters, as hours.js reads them
    ("א'-ש' 07:00-14:00", True),
    ("מוצאי שבת 20:00-23:00", True),  # Saturday evening
    ("שישי-שבת 9-14", True),
    ("", False),
    ("Sun-Thu 08:00-16:00, Fri 08:00-14:00", False),  # ohad-nursery, prod 08/12
    ("Sun-Fri 07:30-14:00", False),  # pitputim, prod 08/12
    ("שבת סגור", False),
    ("שבת: סגור", False),
    ("Sat closed", False),
    ("Sat: closed", False),
    ("Saturday closed", False),
    ("ראשון-חמישי 09:00-17:00, בשבת סגור", False),
    ("ערב שבת 10:00-14:00", False),  # Friday
    ("Satay 2 for 1", False),
    ("ראש 10:00", False),  # ש inside a word is not a day letter
]


class TestHoursText:
    @pytest.mark.parametrize(("hours", "expected"), CORPUS)
    def test_python_rule(self, hours, expected):
        assert hours_open_saturday(hours) is expected

    def test_none_is_not_open(self):
        assert not hours_open_saturday(None)


class TestSqlAgreesWithPython:
    def test_every_corpus_line_gives_the_same_answer(self, client, db):
        for i, (hours, _) in enumerate(CORPUS):
            _biz(db, f"עסק {i:02d}", hours=hours)
        rows = client.get("/producers", params={"limit": 100}).json()
        assert len(rows) == len(CORPUS)  # control: every line is in the list
        flag = {p["name"]: p["open_saturday"] for p in rows}
        kept, _ = _names(client, open_saturday="true", limit=100)
        for i, (hours, expected) in enumerate(CORPUS):
            name = f"עסק {i:02d}"
            assert flag[name] is expected, f"card flag: {hours!r}"
            assert (name in kept) is expected, f"filter: {hours!r}"


class TestFilter:
    def test_absent_leaves_the_listing_alone(self, client, db):
        _biz(db, "שבת", hours="Sat 10:00-14:00")
        _biz(db, "בלי שעות")
        names, _ = _names(client)
        assert names == ["בלי שעות", "שבת"]

    def test_keeps_only_saturday_businesses(self, client, db):
        _biz(db, "שעות בשבת", hours="Sun-Sat 08:00-16:00")
        _biz(
            db,
            "הזמנות בשבת",
            window={"saturday": [{"open": "20:00", "close": "23:00"}]},
        )
        _biz(db, "סגור בשבת", hours="Sun-Fri 07:30-14:00")
        _biz(db, "חלון ריק", window={"saturday": []})
        _biz(db, "בלי שעות")
        names, r = _names(client, open_saturday="true")
        assert names == ["הזמנות בשבת", "שעות בשבת"]
        # The count query carries the same condition (X-Total-Count).
        assert r.headers["X-Total-Count"] == "2"

    def test_a_location_open_on_saturday_counts(self, client, db):
        p = _biz(db, "דוכן בשוק")
        db.add(
            ProducerLocation(
                producer_id=p.id,
                kind="market_stand",
                is_primary=False,
                city="תל אביב",
                lat=32.08,
                lng=34.78,
                location_precision="exact",
                opening_hours="Sat 09:00-13:00",
            )
        )
        db.commit()
        _biz(db, "אחר", hours="Sun 09:00-13:00")
        names, _ = _names(client, open_saturday="true")
        assert names == ["דוכן בשוק"]

    def test_false_filters_nothing(self, client, db):
        _biz(db, "שבת", hours="Sat 10:00-14:00")
        _biz(db, "חול", hours="Sun 10:00-14:00")
        names, _ = _names(client, open_saturday="false")
        assert names == ["חול", "שבת"]


class TestRowFlag:
    def test_the_list_row_says_it(self, client, db):
        _biz(db, "שבת", hours="Sat 10:00-14:00")
        _biz(db, "חול", hours="Sun 10:00-14:00")
        rows = {p["name"]: p["open_saturday"] for p in client.get("/producers").json()}
        assert rows == {"שבת": True, "חול": False}

    def test_order_window_and_location_set_it_too(self, client, db):
        _biz(
            db,
            "הזמנות בשבת",
            window={"saturday": [{"open": "20:00", "close": "23:00"}]},
        )
        p = _biz(db, "דוכן בשוק")
        db.add(
            ProducerLocation(
                producer_id=p.id,
                kind="market_stand",
                is_primary=False,
                city="תל אביב",
                lat=32.08,
                lng=34.78,
                location_precision="exact",
                opening_hours="Sat 09:00-13:00",
            )
        )
        db.commit()
        _biz(db, "חלון ריק", window={"saturday": []})
        # Not a list of windows: closed on both sides (review 8/12).
        _biz(db, "שקר", window={"saturday": False})
        _biz(db, "מחרוזת", window={"saturday": "0"})
        rows = {p["name"]: p["open_saturday"] for p in client.get("/producers").json()}
        assert rows == {
            "הזמנות בשבת": True,
            "דוכן בשוק": True,
            "חלון ריק": False,
            "שקר": False,
            "מחרוזת": False,
        }
        names, _ = _names(client, open_saturday="true")
        assert names == ["דוכן בשוק", "הזמנות בשבת"]


class TestMcp:
    def test_the_agent_can_ask_for_it(self, db):
        _biz(db, "שבת", hours="Sat 10:00-14:00")
        _biz(db, "חול", hours="Sun 10:00-14:00")
        out = search_businesses(db, {"open_saturday": True})
        assert [r["name"] for r in out["results"]] == ["שבת"]
        assert out["results"][0]["open_saturday"] is True

    def test_a_non_boolean_is_refused(self, db):
        with pytest.raises(ToolInputError):
            search_businesses(db, {"open_saturday": "yes"})
