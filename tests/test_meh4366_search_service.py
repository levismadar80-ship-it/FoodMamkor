"""MEH-4366 — one entry point for business search (services/search_service.py).

What these hold:
* every query parameter GET /producers takes reaches search_service as a
  SearchFilters field (a new axis cannot skip the seam);
* SearchFilters with only some fields set finds exactly what the old
  keyword call found, for ~30 query + filter combinations over a seeded
  catalog (0, 1 and many results), so the defaults are a no-op;
* the MCP tool and the hero dropdown go through the same seam;
* build_search_document reads a business into one flat document.
"""

import inspect
import uuid
from dataclasses import fields

import pytest

from app.models.models import Product
from app.routers import producers as producers_router
from app.services import mcp_directory
from app.services import search_service as search_service_module
from app.services.producer_listing import build_producers_query
from app.services.search_service import (
    SearchFilters,
    build_search_document,
    search,
)
from conftest import make_category, make_producer

# Route parameters that are plumbing, not search axes.
# `cursor` (MEH-2109) is decoded in the route into `offset` and
# `created_before`, which ARE SearchFilters fields. `facets` (MEH-4239) asks for
# counts in a header, and `as_typed` (MEH-4562)
# turns the spelling correction off; it is how to search, not what for.
_NOT_AXES = {"request", "response", "db", "current_user", "cursor", "as_typed", "facets"}


def _world(db):
    cheese = make_category(db, name="גבינות")
    honey = make_category(db, name="דבש")
    a = make_producer(db, name="מחלבת הגבעה", city="חיפה", category=cheese)
    b = make_producer(
        db,
        name="מכוורת העמק",
        city="עפולה",
        category=honey,
        delivery_cities=["חיפה", "תל אביב"],
    )
    c = make_producer(db, name="גבינות השרון", city="תל אביב", category=cheese)
    db.add(
        Product(
            id=uuid.uuid4(),
            producer_id=a.id,
            name="גבינת עיזים",
            description="",
            is_vegetarian=True,
        )
    )
    db.add(
        Product(
            id=uuid.uuid4(),
            producer_id=b.id,
            name="דבש פרחי בר",
            description="",
            is_vegan=True,
        )
    )
    db.add(
        Product(
            id=uuid.uuid4(),
            producer_id=c.id,
            name="לבנה",
            description="",
            is_gluten_free=True,
        )
    )
    db.commit()
    return a, b, c


_COMBOS = [
    {},
    {"search_q": "גבינה"},
    {"search_q": "גבינת עיזים"},
    {"search_q": "דבש"},
    {"search_q": "דבש חיפה"},
    {"search_q": "משלוח דבש"},
    {"search_q": "אין כזה דבר בכלל"},
    {"search_q": "lcw"},  # keyboard-layout re-read
    {"city": "חיפה"},
    {"city": "תל אביב"},
    {"city": "אילת"},
    {"near_city": "חיפה"},
    {"delivery_city": "חיפה"},
    {"delivery_city": "באר שבע"},
    {"has_delivery": True},
    {"has_delivery": False},
    {"vegan": True},
    {"vegetarian": True},
    {"gluten_free": True},
    {"lactose_free": True},
    {"kosher": True},
    {"kosher": False},
    {"verified": True},
    {"search_q": "גבינה", "city": "תל אביב"},
    {"search_q": "גבינה", "vegetarian": True},
    {"sort": "newest"},
    {"sort": "rating"},
    {"limit": 1},
    {"limit": 1, "offset": 1},
    {"pickup_points": True},
    {"site_orders": True},
    {"open_for_orders_now": True},
]


def _ids(rows):
    return [str(p.id) for p in rows]


@pytest.mark.parametrize("kwargs", _COMBOS, ids=[repr(c) for c in _COMBOS])
def test_partial_filters_find_what_the_keyword_call_found(db, kwargs):
    _world(db)
    old_rows, old_total = build_producers_query(db, **kwargs)
    new_rows, new_total = search(db, SearchFilters(**kwargs))
    assert (_ids(new_rows), new_total) == (_ids(old_rows), old_total)


def test_the_combos_cover_zero_one_and_many(db):
    _world(db)
    totals = {build_producers_query(db, **kw)[1] for kw in _COMBOS}
    assert 0 in totals
    assert 1 in totals
    assert any(t > 1 for t in totals)


def test_every_producers_route_parameter_is_a_search_axis():
    route_params = set(inspect.signature(producers_router.list_producers).parameters)
    axes = {f.name for f in fields(SearchFilters)}
    missing = route_params - _NOT_AXES - axes
    assert missing == set(), f"/producers params with no SearchFilters field: {missing}"


def test_mcp_tool_searches_through_the_seam(db, monkeypatch):
    _world(db)
    calls = []
    real = mcp_directory.search_result

    def spy(session, filters, **kwargs):
        calls.append((filters, kwargs))
        return real(session, filters, **kwargs)

    monkeypatch.setattr(mcp_directory, "search_result", spy)
    out = mcp_directory.search_businesses(db, {"query": "דבש"})
    assert len(calls) == 1
    [(filters, kwargs)] = calls
    assert isinstance(filters, SearchFilters)
    assert kwargs == {"ai_fallbacks": False}  # MEH-4900: no AI step for an assistant
    assert out["total"] >= 1


def test_hero_dropdown_queries_businesses_through_the_seam(client, db, monkeypatch):
    _world(db)
    seen = []
    from app.routers import search as search_router

    real = search_service_module.dropdown_producers

    def spy(session, text, limit):
        seen.append(text)
        return real(session, text, limit)

    monkeypatch.setattr(search_router, "dropdown_producers", spy)
    r = client.get("/search", params={"q": "דבש"})
    assert r.status_code == 200
    assert seen == ["דבש"]
    assert [p["name"] for p in r.json()["producers"]] == ["מכוורת העמק"]


def test_dropdown_puts_the_exact_name_first(db):
    _world(db)
    rows = search_service_module.dropdown_producers(db, "גבינות השרון", 10)
    assert rows[0].name == "גבינות השרון"


_ROUTE_PARAMS = [
    {"city": "חיפה"},
    {"delivery_city": "חיפה"},
    {"q": "גבינה", "sort": "newest"},
    {"category": "{cheese}", "limit": 1},
    {"has_delivery": "true"},
    {"vegan": "true"},
]


@pytest.mark.parametrize("params", _ROUTE_PARAMS, ids=lambda p: ",".join(p))
def test_producers_route_returns_what_the_listing_query_returns(client, db, params):
    _a, b, _c = _world(db)
    cheese_id = next(c.id for c in _a.categories)
    # The route's default order changes daily; one order on both sides.
    params = {"sort": "newest", **params}
    query = {k: (str(cheese_id) if v == "{cheese}" else v) for k, v in params.items()}
    r = client.get("/producers", params=query)
    assert r.status_code == 200, r.text
    # The route takes the text as ?q= (alias of search_q).
    kw = {("search_q" if k == "q" else k): v for k, v in query.items()}
    for flag in ("vegan", "has_delivery"):
        if flag in kw:
            kw[flag] = True
    if "category" in kw:
        kw["category"] = [int(kw["category"])]
    if "limit" in kw:
        kw["limit"] = int(kw["limit"])
    rows, total = build_producers_query(db, **kw)
    body = r.json()
    got = [p["id"] for p in (body["items"] if isinstance(body, dict) else body)]
    assert got == [str(p.id) for p in rows]


def test_search_document_reads_one_business(db):
    _a, b, _c = _world(db)
    db.refresh(b)
    doc = build_search_document(b)
    assert doc["id"] == str(b.id)
    assert doc["name"] == "מכוורת העמק"
    assert doc["city"] == "עפולה"
    assert doc["products"] == ["דבש פרחי בר"]
    # vegan counts as vegetarian (MEH-1438)
    assert doc["diet"] == ["vegan", "vegetarian"]
    assert doc["delivery_cities"] == ["חיפה", "תל אביב-יפו"]
    assert doc["has_delivery"] is True
    assert doc["kashrut_verified"] is False
    assert doc["categories"] == [b.categories[0].slug]
