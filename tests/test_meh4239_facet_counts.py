"""MEH-4239 — GET /producers?facets=true: a number next to each filter option.

The one promise: the number equals the total the same list returns once the
option is on, with every filter already on kept. So each case turns the option
on for real and compares, instead of holding expected numbers by hand.

Discrimination: drop the base filters in `_facet_changes`' caller (count from
SearchFilters() instead of `replace(filters, ...)`) and every case with a base
filter goes red; build «cuisine» without the styles already on and the cuisine
case goes red.
"""

import json
from datetime import timedelta

import pytest
from sqlalchemy import event

from app.database import engine
from app.models import DeliveryArea, ProducerLocation
from app.models.catalog import Product
from app.services import search_service
from app.utils.clock import israel_today
from tests.conftest import make_producer

HAIFA = "חיפה"
DAY = "in three days"


def _day():
    """Read when the test runs, not when the file loads."""
    return israel_today() + timedelta(days=3)


def _seed(db):
    a = make_producer(db, name="מאפיית הגל", city=HAIFA)
    a.cuisine_styles = ["mizrahi"]
    db.add(Product(producer_id=a.id, name="לחם", is_vegan=True))
    db.add(DeliveryArea(producer_id=a.id, city=HAIFA, delivery_day="שישי"))
    b = make_producer(db, name="מחלבת הנחל", city="עכו")
    b.cuisine_styles = ["asian"]
    db.add(ProducerLocation(producer_id=b.id, kind="pickup", city=HAIFA))
    db.add(Product(producer_id=b.id, name="גבינה", is_gluten_free=True))
    c = make_producer(db, name="משק הכרם", city="אילת")
    db.add(Product(producer_id=c.id, name="זיתים", is_vegan=True))
    db.add(DeliveryArea(producer_id=c.id, city="אילת"))
    db.commit()


def _get(client, params):
    resp = client.get("/producers", params=params)
    assert resp.status_code == 200, resp.text
    return resp


def _counts(client, params):
    return json.loads(
        _get(client, [*params, ("facets", "true")]).headers["X-Facet-Counts"]
    )


def _turned_on(params, key):
    name, _, value = key.partition(":")
    kept = [(k, v) for k, v in params if k != name or name == "cuisine"]
    return [*kept, (name, value or "true")]


@pytest.mark.parametrize(
    "params",
    [
        [],
        [("near_city", HAIFA)],
        [("delivery_city", HAIFA)],
        [("has_delivery", "true")],
        [("vegan", "true"), ("has_delivery", "true")],
        [("cuisine", "mizrahi")],
        [("q", "גבינה")],
        [("kosher", "false"), ("delivery_days", "שישי")],
        [("lat", "32.79"), ("lng", "34.98"), ("radius_km", "50")],
        [("available_on", DAY), ("near_city", HAIFA)],
        [("q", "dchbv")],  # «גבינה» typed on the English keyboard
    ],
    ids=lambda p: "&".join(f"{k}={v}" for k, v in p) or "no filter",
)
def test_every_number_is_what_the_list_returns(client, db, params):
    _seed(db)
    params = [(k, _day().isoformat() if v == DAY else v) for k, v in params]
    counts = _counts(client, params)
    wrong = {}
    for key, number in counts.items():
        total = int(_get(client, _turned_on(params, key)).headers["X-Total-Count"])
        if total != number:
            wrong[key] = (number, total)
    assert wrong == {}


def test_the_numbers_follow_the_filters_that_are_on(client, db):
    _seed(db)
    assert _counts(client, [])["vegan"] == 2
    assert (
        _counts(client, [("near_city", HAIFA)])["vegan"] == 1
    )  # 1 of the 2 is in Eilat
    assert _counts(client, [("vegan", "true")])["gluten_free"] == 0
    assert _counts(client, [("cuisine", "mizrahi")])["cuisine:asian"] == 2  # OR


def test_a_misspelt_search_counts_the_corrected_word(client, db, monkeypatch):
    _seed(db)
    monkeypatch.setattr(search_service, "correct_query", lambda *_a, **_k: "גבינה")
    resp = _get(client, [("q", "גבינהה"), ("facets", "true")])
    assert resp.headers["X-Total-Count"] == "1"
    assert json.loads(resp.headers["X-Facet-Counts"])["gluten_free"] == 1


def test_no_numbers_when_the_rows_came_from_a_fallback(client, db, monkeypatch):
    """The meaning-based rows are not these filters' rows: no number is sent."""
    _seed(db)
    monkeypatch.setattr(search_service, "correct_query", lambda *_a, **_k: None)
    monkeypatch.setattr(
        search_service,
        "_semantic_fallback",
        lambda db, _f: search_service.build_producers_query(db, log_search=False),
    )
    resp = _get(client, [("q", "משהו שאין"), ("facets", "true")])
    assert resp.headers["X-Total-Count"] == "3"
    assert "X-Facet-Counts" not in resp.headers


def test_a_text_search_leaves_out_an_option_that_counts_zero(client, db):
    """The list would go on to its fallbacks there, so 0 would be a guess."""
    _seed(db)
    counts = _counts(client, [("q", "גבינה")])
    assert "vegan" not in counts
    assert counts["gluten_free"] == 1


def _selects(db, **filters):
    asked = search_service.SearchFilters(limit=1, **filters)
    found = search_service.search_result(db, asked, log_search=False)
    seen: list[str] = []

    def note(_conn, _cursor, statement, *_rest):
        seen.append(statement)

    event.listen(engine, "before_cursor_execute", note)
    try:
        assert search_service.facet_counts(db, asked, found)
    finally:
        event.remove(engine, "before_cursor_execute", note)
    return len(seen)


def test_the_numbers_are_asked_together(db, monkeypatch):
    """One query per option made 66 trips to the database, 857 with a date
    (Sentry MEHAMAKOR-BACKEND-3C). More options must not mean more trips."""
    _seed(db)
    every = search_service._facet_changes
    all_plain, all_on_a_day = _selects(db), _selects(db, available_on=_day())
    monkeypatch.setattr(
        search_service,
        "_facet_changes",
        lambda f: {
            k: v
            for k, v in every(f).items()
            if k in ("vegan", "has_delivery", "pickup_points")
        },
    )
    assert all_plain == _selects(db) == 1
    assert all_on_a_day == _selects(db, available_on=_day())


def test_a_failed_count_leaves_the_list_standing(client, db, monkeypatch):
    _seed(db)

    def broken(_filters):
        raise RuntimeError("count")

    monkeypatch.setattr(search_service, "_facet_changes", broken)
    resp = _get(client, [("facets", "true")])
    assert len(resp.json()) == 3
    assert "X-Facet-Counts" not in resp.headers


def test_without_the_parameter_nothing_is_counted(client, db):
    _seed(db)
    assert "X-Facet-Counts" not in _get(client, []).headers


def test_every_yes_filter_of_the_list_has_a_number():
    """A new yes/no filter must get a number, or a line here that says why not."""
    without = {"require_physical"}  # how a map search reads places, not an option
    flags = {
        name
        for name, field in search_service.SearchFilters.__dataclass_fields__.items()
        if str(field.type).startswith("bool")
    }
    assert flags - without == set(search_service.FACET_FLAGS)


def test_past_the_limit_the_list_comes_without_counts(client, db, monkeypatch):
    """MEH-4900: the counts have a smaller limit than the list."""
    monkeypatch.setattr("app.routers.producers.FACETS_LIMIT", "1/minute")
    make_producer(db, name="מאפייה", status="approved")
    first, second = (
        client.get("/producers", params={"facets": True, "limit": 1}) for _ in "ab"
    )
    assert "x-facet-counts" in first.headers
    assert second.status_code == 200 and len(second.json()) == 1
    assert "x-facet-counts" not in second.headers
    # Nobody else gets the answer that lacks the numbers.
    assert "s-maxage" in first.headers["cache-control"]
    assert second.headers["cache-control"] == "no-store"
