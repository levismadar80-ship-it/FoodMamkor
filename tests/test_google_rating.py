"""MEH-1490 — GET /producers/{id}/google-rating (live-fetch Google trust line).

The endpoint is a read-only proxy to Google Places API (New). It must:
  - return 200 + {rating, user_rating_count, google_maps_uri} only when the
    producer has a mapped place_id AND the live profile has ≥ MIN_REVIEWS (10);
  - return 204 (empty) for: no place_id / count < 10 / any API error / no key;
  - return 404 for an unknown producer id;
  - NEVER persist any Google value (ToS §3.2.3(b) No Caching).

Google is never actually called: _fetch_place_details is monkeypatched so the
suite is deterministic and offline (mirrors test_api.py's Anthropic mocks).
"""

from datetime import date

import pytest

from conftest import auth_header, make_producer, make_user

from app.models import Producer
from app.routers import google_rating

PLACE_ID = "ChIJN1t_tDeuEmsRUsoyG83frY4"


def _map_place(db, producer, place_id=PLACE_ID):
    """Attach a mapped place_id to an existing producer row."""
    producer.google_place_id = place_id
    db.commit()


def test_eligible_returns_200_with_live_fields(client, db, monkeypatch):
    """place_id mapped + count ≥ 10 → 200 with the three Google fields."""
    p = make_producer(db)
    _map_place(db, p)
    monkeypatch.setattr(
        google_rating,
        "_fetch_place_details",
        lambda place_id: {
            "rating": 4.7,
            "user_rating_count": 128,
            "google_maps_uri": "https://maps.google.com/?cid=123",
        },
    )
    r = client.get(f"/producers/{p.id}/google-rating")
    assert r.status_code == 200
    body = r.json()
    assert body["rating"] == 4.7
    assert body["user_rating_count"] == 128
    assert body["google_maps_uri"] == "https://maps.google.com/?cid=123"


def test_no_place_id_returns_204_without_calling_google(client, db, monkeypatch):
    """Unmapped producer → 204, and Google is never called."""
    p = make_producer(db)  # google_place_id stays NULL

    def _boom(place_id):
        raise AssertionError("Google must not be called when there is no place_id")

    monkeypatch.setattr(google_rating, "_fetch_place_details", _boom)
    r = client.get(f"/producers/{p.id}/google-rating")
    assert r.status_code == 204
    assert r.content == b""


def test_seeded_demo_uses_neither_google_nor_rating_budget(client, db, monkeypatch):
    from scripts._seed_demo_business_p01 import DEMO_PRODUCER

    p = make_producer(db)
    _map_place(db, p, DEMO_PRODUCER["google_place_id"])
    monkeypatch.setattr(google_rating.settings, "google_places_api_key", "test-key")
    calls = []
    monkeypatch.setattr(google_rating, "_take_daily_slot", lambda: not calls.append("budget"))
    monkeypatch.setattr(google_rating, "_fetch_place_details", lambda _: calls.append("google"))
    response = client.get(f"/producers/{p.id}/google-rating")
    assert response.status_code == 204
    assert not calls


def test_below_min_reviews_returns_204(client, db, monkeypatch):
    """Live profile with < 10 reviews → 204 (cannibalization gate)."""
    p = make_producer(db)
    _map_place(db, p)
    monkeypatch.setattr(
        google_rating,
        "_fetch_place_details",
        lambda place_id: {
            "rating": 5.0,
            "user_rating_count": 9,  # one below the threshold (Sapir 29/11: 10)
            "google_maps_uri": "https://maps.google.com/?cid=1",
        },
    )
    r = client.get(f"/producers/{p.id}/google-rating")
    assert r.status_code == 204


def test_exactly_min_reviews_returns_200(client, db, monkeypatch):
    """Boundary: exactly 10 reviews is eligible (>= MIN_REVIEWS)."""
    p = make_producer(db)
    _map_place(db, p)
    monkeypatch.setattr(
        google_rating,
        "_fetch_place_details",
        lambda place_id: {
            "rating": 4.0,
            "user_rating_count": 10,
            "google_maps_uri": "https://maps.google.com/?cid=2",
        },
    )
    r = client.get(f"/producers/{p.id}/google-rating")
    assert r.status_code == 200


def test_api_error_returns_204(client, db, monkeypatch):
    """Any Google API error → helper returns None → 204 (fail-quiet)."""
    p = make_producer(db)
    _map_place(db, p)
    monkeypatch.setattr(google_rating, "_fetch_place_details", lambda place_id: None)
    r = client.get(f"/producers/{p.id}/google-rating")
    assert r.status_code == 204


def test_unknown_producer_returns_404(client):
    """A non-existent producer id → 404 (the only non-204 error path)."""
    r = client.get("/producers/00000000-0000-0000-0000-000000000000/google-rating")
    assert r.status_code == 404


def test_helper_fail_quiets_without_api_key(monkeypatch):
    """No GOOGLE_PLACES_API_KEY → _fetch_place_details returns None, never calls
    httpx (dormant + free until an operator sets the key)."""
    from app.config import settings

    monkeypatch.setattr(settings, "google_places_api_key", "", raising=False)

    def _no_http(*args, **kwargs):
        raise AssertionError("httpx must not be called when the key is unset")

    monkeypatch.setattr(google_rating.httpx, "get", _no_http)
    assert google_rating._fetch_place_details(PLACE_ID) is None


def test_no_rating_persistence_on_the_model():
    """ToS §3.2.3(b) invariant: the ONLY stored Google datum is place_id — no
    rating / userRatingCount column may ever exist on Producer."""
    assert hasattr(Producer, "google_place_id")
    for forbidden in (
        "google_rating",
        "google_avg_rating",
        "google_user_rating_count",
        "google_reviews_count",
        "google_rating_cached_at",
    ):
        assert not hasattr(Producer, forbidden), (
            f"Producer.{forbidden} must not exist — MEH-1490 is live-fetch only"
        )


# ---------------------------------------------------------------------------
# MEH-1506 — GET /admin/producers/{id}/google-place-candidates (admin lookup).
# Google is never really called: _search_place_candidates is monkeypatched.
# ---------------------------------------------------------------------------

_CANDIDATES = [
    {
        "place_id": "ChIJaaa",
        "display_name": "מאפיית הכפר",
        "formatted_address": "הרצל 1, כפר סבא",
        "user_rating_count": 128,
    },
    {
        "place_id": "ChIJbbb",
        "display_name": "מאפיית הכפר הקטן",
        "formatted_address": "ויצמן 3, כפר סבא",
        "user_rating_count": 7,  # below MIN_REVIEWS — shown with a note, still pickable
    },
]


def _admin_headers(db):
    return auth_header(make_user(db, role="admin"))


def test_candidates_admin_results_returns_200(client, db, monkeypatch):
    """Admin + Google returns matches → 200 with up to 3 candidates (name,
    address, count). The low-count candidate is included (UI adds the note)."""
    p = make_producer(db)
    monkeypatch.setattr(
        google_rating, "_search_place_candidates", lambda name, city: _CANDIDATES
    )
    r = client.get(
        f"/admin/producers/{p.id}/google-place-candidates", headers=_admin_headers(db)
    )
    assert r.status_code == 200
    body = r.json()
    assert [c["place_id"] for c in body["candidates"]] == ["ChIJaaa", "ChIJbbb"]
    assert body["candidates"][0]["user_rating_count"] == 128
    assert body["candidates"][1]["user_rating_count"] == 7  # kept, not filtered


def test_candidates_no_results_returns_204(client, db, monkeypatch):
    """Admin + no Google matches → 204 (fail-quiet, no body)."""
    p = make_producer(db)
    monkeypatch.setattr(
        google_rating, "_search_place_candidates", lambda name, city: None
    )
    r = client.get(
        f"/admin/producers/{p.id}/google-place-candidates", headers=_admin_headers(db)
    )
    assert r.status_code == 204
    assert r.content == b""


def test_candidates_no_key_returns_204(client, db, monkeypatch):
    """No GOOGLE_PLACES_API_KEY → 204, and httpx is never called (dormant)."""
    p = make_producer(db)
    from app.config import settings

    monkeypatch.setattr(settings, "google_places_api_key", "", raising=False)

    def _no_http(*args, **kwargs):
        raise AssertionError("httpx must not be called when the key is unset")

    monkeypatch.setattr(google_rating.httpx, "post", _no_http)
    r = client.get(
        f"/admin/producers/{p.id}/google-place-candidates", headers=_admin_headers(db)
    )
    assert r.status_code == 204


def test_candidates_non_admin_returns_403(client, db, monkeypatch):
    """A non-admin (consumer) is refused with 403 — never reaches Google."""
    p = make_producer(db)

    def _boom(name, city):
        raise AssertionError("Google must not be searched for a non-admin")

    monkeypatch.setattr(google_rating, "_search_place_candidates", _boom)
    headers = auth_header(make_user(db, role="consumer"))
    r = client.get(f"/admin/producers/{p.id}/google-place-candidates", headers=headers)
    assert r.status_code == 403


def test_candidates_unknown_producer_returns_404(client, db):
    """Admin + a non-existent producer id → 404."""
    r = client.get(
        "/admin/producers/00000000-0000-0000-0000-000000000000/google-place-candidates",
        headers=_admin_headers(db),
    )
    assert r.status_code == 404


def test_candidates_admin_query_replaces_name_and_city(client, db, monkeypatch):
    """MEH-2602: when name + city found nothing, the admin types the name the
    business uses on Google; that text is the whole query."""
    p = make_producer(db)
    seen = []
    monkeypatch.setattr(
        google_rating,
        "_search_place_candidates",
        lambda name, city: seen.append((name, city)) or _CANDIDATES,
    )
    r = client.get(
        f"/admin/producers/{p.id}/google-place-candidates",
        params={"q": "  מאפיית הכפר כפר סבא "},
        headers=_admin_headers(db),
    )
    assert r.status_code == 200
    assert seen == [("מאפיית הכפר כפר סבא", None)]

    seen.clear()
    client.get(
        f"/admin/producers/{p.id}/google-place-candidates",
        params={"q": "   "},
        headers=_admin_headers(db),
    )
    assert seen == [(p.name, p.city)], "a blank q falls back to name + city"


# ---------------------------------------------------------------------------
# MEH-2886 chunk 3 — the DB connection is back in the pool BEFORE Google is
# called. The stand-in for the Google call reads engine.pool.checkedout() at
# the moment it runs.
# ---------------------------------------------------------------------------


def _pool_checkedout() -> int:
    from app.database import engine

    return engine.pool.checkedout()


def test_rating_releases_connection_before_google_call(client, db, monkeypatch):
    p = make_producer(db)
    _map_place(db, p)
    producer_id = p.id
    db.close()  # the seed session must not hold a connection into the request
    assert _pool_checkedout() == 0, "pool not idle before the request"
    readings = []

    def probe(place_id):
        readings.append((place_id, _pool_checkedout()))
        return {
            "rating": 4.7,
            "user_rating_count": 128,
            "google_maps_uri": "https://maps.google.com/?cid=123",
        }

    monkeypatch.setattr(google_rating, "_fetch_place_details", probe)
    r = client.get(f"/producers/{producer_id}/google-rating")

    assert r.status_code == 200, r.text
    assert readings, "the Google call never ran — nothing measured"
    assert readings == [(PLACE_ID, 0)], (
        f"{readings[0][1]} connection(s) checked out during the Google call"
    )


def test_candidates_release_connection_before_google_call(client, db, monkeypatch):
    p = make_producer(db)
    producer_id, name, city = p.id, p.name, p.city
    headers = _admin_headers(db)
    db.close()
    assert _pool_checkedout() == 0, "pool not idle before the request"
    readings = []

    def probe(q_name, q_city):
        readings.append((q_name, q_city, _pool_checkedout()))
        return _CANDIDATES

    monkeypatch.setattr(google_rating, "_search_place_candidates", probe)
    r = client.get(
        f"/admin/producers/{producer_id}/google-place-candidates", headers=headers
    )

    assert r.status_code == 200, r.text
    assert readings, "the Google search never ran — nothing measured"
    # The name + city read before the close are still what is searched.
    assert readings == [(name, city, 0)], (
        f"{readings[0][2]} connection(s) checked out during the Google search"
    )


# ---------------------------------------------------------------------------
# MEH-4061 — daily cap on billed Place Details calls (stay in the free tier).
# ---------------------------------------------------------------------------

@pytest.fixture
def capped(monkeypatch):
    """A key is set, the day is frozen, the counter starts at zero, and every
    real Google call is recorded instead of made."""
    from app.config import settings

    monkeypatch.setattr(settings, "google_places_api_key", "test-key", raising=False)
    today = {"d": date(2026, 11, 30)}
    monkeypatch.setattr(google_rating, "israel_today", lambda: today["d"])
    google_rating._reset_daily_cap()
    calls = []

    def _fake(place_id):
        calls.append(place_id)
        return {
            "rating": 4.6,
            "user_rating_count": 110,
            "google_maps_uri": "https://maps.google.com/?cid=1",
        }

    monkeypatch.setattr(google_rating, "_fetch_place_details", _fake)
    yield today, calls
    google_rating._reset_daily_cap()


def test_cap_stops_google_calls_after_daily_limit(client, db, monkeypatch, capped):
    """Call number CAP+1 on the same Israel day → 204 and Google is not called."""
    _today, calls = capped
    monkeypatch.setattr(google_rating, "GOOGLE_DAILY_CALL_CAP", 3)
    p = make_producer(db)
    _map_place(db, p)
    statuses = [client.get(f"/producers/{p.id}/google-rating").status_code for _ in range(4)]
    assert statuses == [200, 200, 200, 204]
    assert len(calls) == 3


def test_cap_resets_on_new_israel_day(client, db, monkeypatch, capped):
    today, calls = capped
    monkeypatch.setattr(google_rating, "GOOGLE_DAILY_CALL_CAP", 1)
    p = make_producer(db)
    _map_place(db, p)
    assert client.get(f"/producers/{p.id}/google-rating").status_code == 200
    assert client.get(f"/producers/{p.id}/google-rating").status_code == 204
    today["d"] = date(2026, 12, 1)
    assert client.get(f"/producers/{p.id}/google-rating").status_code == 200
    assert len(calls) == 2


def test_cap_does_not_count_unmapped_producer(client, db, monkeypatch, capped):
    """No place_id → no Google call → the slot is not spent."""
    _today, calls = capped
    monkeypatch.setattr(google_rating, "GOOGLE_DAILY_CALL_CAP", 1)
    unmapped = make_producer(db)
    for _ in range(3):
        assert client.get(f"/producers/{unmapped.id}/google-rating").status_code == 204
    mapped = make_producer(db)
    _map_place(db, mapped)
    assert client.get(f"/producers/{mapped.id}/google-rating").status_code == 200
    assert len(calls) == 1


def test_cap_does_not_count_without_api_key(client, db, monkeypatch, capped):
    """No server key → no billed call → the slot is not spent."""
    from app.config import settings

    monkeypatch.setattr(google_rating, "GOOGLE_DAILY_CALL_CAP", 1)
    p = make_producer(db)
    _map_place(db, p)
    monkeypatch.setattr(settings, "google_places_api_key", "", raising=False)
    for _ in range(3):
        client.get(f"/producers/{p.id}/google-rating")
    monkeypatch.setattr(settings, "google_places_api_key", "test-key", raising=False)
    assert client.get(f"/producers/{p.id}/google-rating").status_code == 200


def test_cap_logs_once_per_day(client, db, monkeypatch, capped, caplog):
    monkeypatch.setattr(google_rating, "GOOGLE_DAILY_CALL_CAP", 1)
    p = make_producer(db)
    _map_place(db, p)
    with caplog.at_level("WARNING", logger=google_rating.log.name):
        for _ in range(4):
            client.get(f"/producers/{p.id}/google-rating")
    hits = [r for r in caplog.records if "daily cap" in r.getMessage()]
    assert len(hits) == 1


def test_default_cap_stays_inside_free_tier():
    """31 days × the cap must stay under Google's 1,000 free Enterprise calls."""
    assert google_rating.GOOGLE_DAILY_CALL_CAP * 31 < 1000
