"""MEH-4098 — «חיפושים שלא מצאו כלום» on the admin analytics page.

GET /admin/analytics returns `search_misses`: the results-page searches that
found no business in the last 30 days, grouped by the text folded to lower
case and trimmed, most frequent first. The window is measured on the UTC
clock the rows are written with (utc_now), so the seeds use it too; the
edges sit a full day away from the 30-day line.
"""

from datetime import timedelta

import pytest

from app.models import SearchQuery
from app.services.admin_dashboard import SEARCH_MISSES_LIMIT
from app.utils.clock import utc_now
from conftest import auth_header, make_user


def _search(db, query, results=0, days_ago=1, city=None):
    db.add(
        SearchQuery(
            query=query,
            results_count=results,
            city=city,
            searched_at=utc_now() - timedelta(days=days_ago),
        )
    )


def _misses(client, db):
    admin = make_user(db, role="admin")
    resp = client.get("/admin/analytics", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    return resp.json()["search_misses"]


def test_zero_result_searches_grouped_and_counted(client, db):
    for q in ("שמן זית אשדוד", " שמן זית אשדוד ", "Kombucha", "kombucha", " KOMBUCHA"):
        _search(db, q)
    _search(db, "קומבוצ'ה")
    db.commit()
    rows = _misses(client, db)
    assert [(r["query"], r["count"]) for r in rows] == [
        ("kombucha", 3),
        ("שמן זית אשדוד", 2),
        ("קומבוצ'ה", 1),
    ]
    assert all(r["last_at"] for r in rows)


def test_searches_with_results_and_old_ones_are_left_out(client, db):
    _search(db, "דבש", results=3)
    _search(db, "גבינת עיזים", days_ago=31)
    _search(db, "לחם מחמצת", days_ago=29)
    db.commit()
    assert [r["query"] for r in _misses(client, db)] == ["לחם מחמצת"]


def test_no_misses_is_an_empty_list(client, db):
    _search(db, "דבש", results=1)
    db.commit()
    assert _misses(client, db) == []


def test_capped_at_the_limit(client, db):
    for i in range(SEARCH_MISSES_LIMIT + 3):
        _search(db, f"מילה {i}")
    _search(db, "מילה 22")  # the last one seeded, now searched twice
    db.commit()
    rows = _misses(client, db)
    assert len(rows) == SEARCH_MISSES_LIMIT
    assert (rows[0]["query"], rows[0]["count"]) == ("מילה 22", 2)


def test_admin_only(client, db):
    user = make_user(db)
    resp = client.get("/admin/analytics", headers=auth_header(user))
    assert resp.status_code == 403


def test_the_towns_chosen_in_those_searches(client, db):
    for city in ("רחובות", "אשדוד", "רחובות", None):
        _search(db, "Kombucha", city=city)
    _search(db, "kombucha", results=2, city="חיפה")  # found something there
    _search(db, "kombucha", days_ago=31, city="אילת")
    _search(db, "טמפה")
    db.commit()
    rows = {r["query"]: r for r in _misses(client, db)}
    assert rows["kombucha"]["count"] == 4
    assert rows["kombucha"]["cities"] == [
        {"city": "רחובות", "count": 2},
        {"city": "אשדוד", "count": 1},
    ]
    assert rows["טמפה"]["cities"] == []


@pytest.mark.parametrize(
    ("chosen", "logged"),
    [
        ({"near_city": " רחובות "}, "רחובות"),
        ({"delivery_city": "רחובות"}, "רחובות"),
        ({"city": "רחובות"}, "רחובות"),
        ({"delivery_cities": ["רחובות"]}, "רחובות"),
        ({"delivery_cities": ["רחובות", "אשדוד"]}, None),
        # One spelling, and never the text of a typed address or an area.
        ({"near_city": "תל אביב"}, "תל אביב-יפו"),
        ({"near_city": "הרצל 5 רחובות"}, None),
        ({"city": "אזור המרכז"}, None),
        ({}, None),
    ],
)
def test_a_search_logs_the_town_it_was_filtered_by(client, db, chosen, logged):
    assert (
        client.get("/producers", params={"q": "קומבוצ'ה", **chosen}).status_code == 200
    )
    assert [row.city for row in db.query(SearchQuery)] == [logged]


def test_a_search_left_in_the_dropdown_is_counted(client, db):
    _search(db, "קינואה סגולה")
    db.commit()
    resp = client.post("/search/miss", json={"q": "  קינואה   סגולה "})
    assert resp.status_code == 204, resp.text
    assert [(r["query"], r["count"]) for r in _misses(client, db)] == [
        ("קינואה סגולה", 2)
    ]


@pytest.mark.parametrize(
    "words", ["050-1234567", "dana@example.com", "הרצל 12", "ק", "   "]
)
def test_words_that_may_be_personal_are_not_kept(client, db, words):
    assert client.post("/search/miss", json={"q": words}).status_code == 204
    assert db.query(SearchQuery).count() == 0


# 60 characters are kept and 200 are taken: a phone past either line still counts.
@pytest.mark.parametrize("words", ["ש" * 60, "Quinoa סגולה " * 5, "ש" * 188])
def test_a_phone_past_the_kept_part_drops_the_whole_search(client, db, words):
    typed = f"{words} 050-1234567"
    assert len(typed) <= 200
    assert client.post("/search/miss", json={"q": typed}).status_code == 204
    assert db.query(SearchQuery).count() == 0


def test_the_longest_search_taken_is_kept_short(client, db):
    assert client.post("/search/miss", json={"q": "ש" * 200}).status_code == 204
    assert [row.query for row in db.query(SearchQuery)] == ["ש" * 60]
    assert client.post("/search/miss", json={"q": "ש" * 201}).status_code == 422
    assert db.query(SearchQuery).count() == 1


def test_a_bot_counts_nothing(client, db):
    resp = client.post(
        "/search/miss", json={"q": "קינואה"}, headers={"User-Agent": "Googlebot/2.1"}
    )
    assert resp.status_code == 204
    assert db.query(SearchQuery).count() == 0


def test_the_next_pages_of_one_search_are_not_more_searches(client, db):
    for offset in (0, 100, 200):
        assert client.get("/producers", params={"q": "קומבוצה", "limit": 100, "offset": offset}).status_code == 200
    assert db.query(SearchQuery).filter(SearchQuery.query == "קומבוצה").count() == 1
