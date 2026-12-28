"""MEH-4149 — every Places Text Search call includes service-area businesses.

Google's Text Search (New) leaves out "pure service-area businesses" (a
business with no storefront address: most home producers here) unless the
request body says `includePureServiceAreaBusinesses: true`. Both callers missed
it, so the admin «חפשי בגוגל» returned nothing for מגבנא (02/12/2026).

The two behavioural tests run each caller against a fake `httpx.post` and read
the body it sent. The last test reads source text on purpose: it holds that no
third module builds its own Text Search request (a new caller would otherwise
re-introduce the bug with no test to catch it).
"""

from pathlib import Path

import pytest

from app.config import settings
from app.routers import google_rating
from app.services import google_profile as gp

REPO = Path(__file__).resolve().parents[1]


class _Resp:
    def __init__(self, data):
        self.status_code = 200
        self._data = data

    def json(self):
        return self._data


# A service-area business as Google returns it: no formattedAddress.
_HOME_BUSINESS = {
    "id": "ChIJ_home_1",
    "displayName": {"text": "מגבנא"},
    "userRatingCount": 8,
}


@pytest.fixture
def sent(monkeypatch):
    monkeypatch.setattr(settings, "google_places_api_key", "test-key")
    bodies: list[dict] = []

    def fake_post(url, headers, json, timeout):
        assert url.endswith("places:searchText")
        bodies.append(json)
        return _Resp({"places": [_HOME_BUSINESS]})

    monkeypatch.setattr(google_rating.httpx, "post", fake_post)
    monkeypatch.setattr(gp.httpx, "post", fake_post)
    return bodies


def test_admin_search_includes_service_area_businesses(sent):
    out = google_rating._search_place_candidates("מגבנא", "כפר תבור")
    assert len(sent) == 1
    assert sent[0]["includePureServiceAreaBusinesses"] is True
    assert sent[0]["textQuery"] == "מגבנא כפר תבור"
    # No storefront address → still a candidate, address simply absent.
    assert out == [
        {
            "place_id": "ChIJ_home_1",
            "display_name": "מגבנא",
            "formatted_address": None,
            "user_rating_count": 8,
        }
    ]


def test_owner_search_includes_service_area_businesses(sent):
    out = gp.search_candidates("מגבנא")
    assert len(sent) == 1
    assert sent[0]["includePureServiceAreaBusinesses"] is True
    assert out == [
        {"place_id": "ChIJ_home_1", "display_name": "מגבנא", "formatted_address": None}
    ]


def test_text_search_request_is_built_in_one_module():
    """Source-text guard: nothing else in backend/app names the endpoint."""
    owners = sorted(
        str(p.relative_to(REPO))
        for p in (REPO / "backend" / "app").rglob("*.py")
        if "places:searchText" in p.read_text(encoding="utf-8")
    )
    assert owners == ["backend/app/services/google_profile.py"], (
        "A Text Search call outside services/google_profile.py must use "
        "google_profile.text_search_request() so it carries "
        "includePureServiceAreaBusinesses (MEH-4149)."
    )
