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


class TestHoursText:
    @pytest.mark.parametrize(
        "hours",
        [
            "Sun-Thu 09:00-18:00, Sat 10:00-14:00",  # the editor's own format
            "Sun-Sat 08:00-16:00",  # a range ending on Saturday
            "Fri-Sat 09:00-13:00",
            "Saturday: 20:00-23:00",
            "ראשון-שבת 09:00-18:00",  # older Hebrew rows
            "שבת: 21:00-23:30",
        ],
    )
    def test_saturday_with_a_time_is_open(self, hours):
        assert hours_open_saturday(hours)

    @pytest.mark.parametrize(
        "hours",
        [
            None,
            "",
            "Sun-Thu 08:00-16:00, Fri 08:00-14:00",  # ohad-nursery, prod 08/12
            "Sun-Fri 07:30-14:00",  # pitputim, prod 08/12
            "שבת סגור",
            "Sat closed",
            "ראשון-חמישי 09:00-17:00, בשבת סגור",
        ],
    )
    def test_no_saturday_time_is_not_open(self, hours):
        assert not hours_open_saturday(hours)


class TestFilter:
    def test_absent_leaves_the_listing_alone(self, client, db):
        _biz(db, "שבת", hours="Sat 10:00-14:00")
        _biz(db, "בלי שעות")
        names, _ = _names(client)
        assert names == ["בלי שעות", "שבת"]

    def test_keeps_only_saturday_businesses(self, client, db):
        _biz(db, "שעות בשבת", hours="Sun-Sat 08:00-16:00")
        _biz(db, "הזמנות בשבת", window={"saturday": [{"open": "20:00", "close": "23:00"}]})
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
