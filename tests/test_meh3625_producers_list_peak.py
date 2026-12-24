"""MEH-3625: a burst of identical GET /producers reads costs one read, a save
shows at once, and a page loads only the product columns a card needs."""

import json
import threading
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import event

from app.models import Product, ProductOptionLink, ProductVariant
from app.routers import producers as producers_router
from app.schemas.producer_out import ProducerListOut
from app.services import listing_cache, page_revalidate
from app.services.search_service import SearchFilters
from tests.conftest import engine, make_producer


@pytest.fixture
def cache_on():
    page_revalidate.install()
    listing_cache.set_enabled(True)


@pytest.fixture
def computed(monkeypatch):
    """Counts how many times the list was really computed."""
    seen: list[SearchFilters] = []
    real = producers_router.search_businesses

    def spy(db, filters, **kwargs):
        seen.append(filters)
        return real(db, filters, **kwargs)

    monkeypatch.setattr(producers_router, "search_businesses", spy)
    return seen


def _two_businesses(db):
    first = make_producer(db, name="מאפיית הבוקר")
    second = make_producer(db, name="חוות הדרור")
    db.add(Product(producer_id=first.id, name="לחם מחמצת", is_vegan=True))
    db.commit()
    return first, second


def test_same_filters_are_computed_once(client, db, cache_on, computed):
    _two_businesses(db)
    plain = client.get("/producers")
    defaults = client.get("/producers?limit=100&offset=0")
    assert len(computed) == 1
    assert defaults.content == plain.content
    assert len(plain.json()) == 2


def test_other_filters_are_computed_apart(client, db, cache_on, computed):
    _two_businesses(db)
    assert len(client.get("/producers").json()) == 2
    assert len(client.get("/producers?limit=1").json()) == 1
    assert len(computed) == 2


def test_the_filter_counts_are_kept_with_the_page(client, db, cache_on, computed):
    """MEH-4239: some 35 count queries, so the second reader gets them ready;
    a page read without them is another one, and a save drops both."""
    _, second = _two_businesses(db)
    asked = "/producers?facets=true&limit=1"
    assert "X-Facet-Counts" not in client.get("/producers?limit=1").headers
    first_read = client.get(asked)
    again = client.get(asked)
    assert len(computed) == 2
    assert json.loads(first_read.headers["X-Facet-Counts"])["vegan"] == 1
    assert again.headers["X-Facet-Counts"] == first_read.headers["X-Facet-Counts"]
    db.add(Product(producer_id=second.id, name="זיתים", is_vegan=True))
    db.commit()
    after = client.get(asked)
    assert json.loads(after.headers["X-Facet-Counts"])["vegan"] == 2


def test_a_save_shows_on_the_next_read(client, db, cache_on):
    first, _ = _two_businesses(db)
    client.get("/producers")
    first.name = "מאפיית הערב"
    db.commit()
    names = {row["name"] for row in client.get("/producers").json()}
    assert "מאפיית הערב" in names


def test_a_page_expires(client, db, cache_on, computed, monkeypatch):
    _two_businesses(db)
    client.get("/producers")
    later = time.monotonic() + listing_cache.TTL_SECONDS + 1
    monkeypatch.setattr(listing_cache.time, "monotonic", lambda: later)
    client.get("/producers")
    assert len(computed) == 2


@pytest.mark.parametrize("query", ["q=לחם", "updated_since=2026-01-01T00:00:00Z"])
def test_search_and_sync_reads_are_never_kept(client, db, cache_on, computed, query):
    _two_businesses(db)
    for _ in range(2):
        assert client.get(f"/producers?{query}").status_code == 200
    assert len(computed) == 2
    assert not listing_cache._pages


def test_a_kept_page_carries_the_same_headers(client, db, cache_on, computed):
    _two_businesses(db)
    first = client.get("/producers?limit=1")
    kept = client.get("/producers?limit=1")
    assert len(computed) == 1
    for name in ("x-total-count", "cache-control", "x-next-cursor", "link"):
        assert first.headers[name] == kept.headers[name]
    assert kept.headers["x-total-count"] == "2"
    assert kept.headers["content-type"] == "application/json"
    rest = client.get(
        "/producers", params={"limit": 1, "cursor": kept.headers["x-next-cursor"]}
    )
    assert {first.json()[0]["id"], rest.json()[0]["id"]} == {
        str(row["id"]) for row in client.get("/producers").json()
    }


def test_the_body_is_what_fastapi_sends_for_the_same_rows(client, db):
    """The route writes its own JSON; FastAPI's response_model is the control."""
    _two_businesses(db)
    control = FastAPI()

    @control.get("/rows", response_model=list[ProducerListOut])
    def rows():
        return producers_router.search_businesses(
            db, SearchFilters(sort="daily")
        ).rows

    sent = client.get("/producers").json()
    assert len(sent) == 2
    assert sent == TestClient(control).get("/rows").json()


def _page(n: int = 0) -> listing_cache.Page:
    return listing_cache.Page(body=b"[]", count=0, total=n, as_of=None)


def test_readers_that_arrive_together_share_one_computation(cache_on):
    started, release = threading.Event(), threading.Event()
    calls: list[int] = []
    got: list[listing_cache.Page] = []

    def slow():
        calls.append(1)
        started.set()
        release.wait(5)
        return _page()

    def read():
        got.append(listing_cache.shared_page(SearchFilters(), slow))

    threads = [threading.Thread(target=read) for _ in range(6)]
    threads[0].start()
    assert started.wait(5)
    for t in threads[1:]:
        t.start()
    time.sleep(0.1)  # let them reach the wait; late ones hit the kept page
    release.set()
    for t in threads:
        t.join(5)
    assert len(got) == 6
    assert len(calls) == 1


def test_a_read_that_began_before_a_save_is_not_kept(cache_on):
    def saved_midway():
        listing_cache.clear()
        return _page(1)

    assert listing_cache.shared_page(SearchFilters(), saved_midway).total == 1
    assert listing_cache.shared_page(SearchFilters(), lambda: _page(2)).total == 2


def test_a_failed_read_is_not_kept(cache_on):
    def broken():
        raise RuntimeError("db is away")

    with pytest.raises(RuntimeError):
        listing_cache.shared_page(SearchFilters(), broken)
    assert listing_cache.shared_page(SearchFilters(), lambda: _page(3)).total == 3


def test_the_number_of_kept_pages_is_bounded(cache_on):
    for i in range(listing_cache.MAX_PAGES + 10):
        listing_cache.shared_page(SearchFilters(offset=i), _page)
    assert len(listing_cache._pages) == listing_cache.MAX_PAGES


def test_nothing_is_kept_while_no_save_can_drop_it(client, db, computed):
    _two_businesses(db)
    client.get("/producers")
    client.get("/producers")
    assert len(computed) == 2


def test_waiters_read_alone_when_the_shared_read_is_stuck(cache_on, monkeypatch):
    monkeypatch.setattr(listing_cache, "WAIT_SECONDS", 0.05)
    started, release = threading.Event(), threading.Event()

    def stuck():
        started.set()
        release.wait(5)
        return _page(1)

    leader = threading.Thread(
        target=lambda: listing_cache.shared_page(SearchFilters(), stuck)
    )
    leader.start()
    assert started.wait(5)
    try:
        assert listing_cache.shared_page(SearchFilters(), lambda: _page(2)).total == 2
        # The next reader leads a new shared read instead of waiting again.
        assert listing_cache.shared_page(SearchFilters(), lambda: _page(3)).total == 3
        assert listing_cache.shared_page(SearchFilters(), lambda: _page(4)).total == 3
    finally:
        release.set()
        leader.join(5)


def _queries(client) -> list[str]:
    seen: list[str] = []

    def record(_conn, _cur, statement, *_):
        seen.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        assert client.get("/producers").status_code == 200
    finally:
        event.remove(engine, "before_cursor_execute", record)
    return seen


def test_more_products_do_not_mean_more_queries(client, db):
    first, second = _two_businesses(db)
    db.add(Product(producer_id=second.id, name="גבינת עיזים"))
    db.commit()
    few = len(_queries(client))
    for i in range(6):
        db.add(Product(producer_id=(first, second)[i % 2].id, name=f"מוצר {i}"))
    db.commit()
    assert len(_queries(client)) == few


def test_the_list_does_not_load_options_or_variants(client, db):
    first, _ = _two_businesses(db)
    product = first.products[0]
    db.add(ProductVariant(product_id=product.id, name="גדול"))
    db.commit()
    sql = "\n".join(_queries(client))
    assert "products.is_vegan" in sql  # the control: products are read
    assert ProductOptionLink.__tablename__ not in sql
    assert ProductVariant.__tablename__ not in sql
    assert "products.description" not in sql
