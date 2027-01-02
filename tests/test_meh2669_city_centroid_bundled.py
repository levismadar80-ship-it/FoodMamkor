"""
Module:   test_meh2669_city_centroid_bundled
Purpose:  The town-centre fallback (MEH-2480) works on a database whose
          `cities` rows carry no coordinates — which is every real one: the
          data.gov.il seed has none. The bundled app/data/city_coordinates.json
          fills the gap; a row that does carry coordinates still wins; places
          whose geocode was wrong are absent rather than pinned elsewhere.
Related:  backend/app/services/city_centroid.py
          backend/app/data/city_coordinates.json
          tests/test_meh2480_city_centroid.py (the DB-row behaviour, unchanged)
History:  MEH-2669 (creation) — staging 05/11: city_centroid returned None for
          every town, so a location saved without a Google suggestion had no
          point and «שליחה לבדיקה» stayed locked.
"""

import json
from collections import defaultdict
from pathlib import Path

from app.data.cities import ISRAEL_CITIES
from app.models import Producer, ProducerLocation
from app.models.models import City
import app.services.city_centroid as cc
from app.services.city_centroid import city_centroid
from app.services.submission_gate import MISSING_LOCATION, submission_missing_items
from tests.conftest import auth_header, make_category, make_user

DATA = (
    Path(__file__).resolve().parent.parent
    / "backend"
    / "app"
    / "data"
    / "city_coordinates.json"
)


def _near(point, lat, lng, tol=0.05):
    assert point is not None, "expected a centroid, got None"
    assert abs(point[0] - lat) < tol and abs(point[1] - lng) < tol, point


class TestBundledFallback:
    def test_town_with_no_row_resolves_from_the_file(self, db):
        assert db.query(City).count() == 0
        _near(city_centroid(db, "זכרון יעקב"), 32.571, 34.953)
        _near(city_centroid(db, "חיפה"), 32.819, 34.998)

    def test_variant_spelling_reaches_the_file_through_city_key(self, db):
        # The file spells «תל אביב - יפו»; the site's chips spell «תל אביב-יפו».
        _near(city_centroid(db, "תל אביב-יפו"), 32.085, 34.782)

    def test_a_neighbourhood_of_the_pick_list_stands_in_its_own_place(self, db):
        # The list offers them as towns; without a point a pickup there had no
        # pin and a market stand there was refused (MEH-4467).
        _near(city_centroid(db, "יפו"), 32.050, 34.752, tol=0.01)
        _near(city_centroid(db, "פלורנטין"), 32.058, 34.770, tol=0.01)
        _near(city_centroid(db, "הדר הכרמל"), 32.809, 34.999, tol=0.01)

    def test_row_without_coordinates_falls_through_to_the_file(self, db):
        # The production shape: the row exists, lat/lng are NULL.
        db.add(City(name_he="בנימינה-גבעת עדה", lat=None, lng=None))
        db.commit()
        _near(city_centroid(db, "בנימינה-גבעת עדה"), 32.520, 34.944)

    def test_a_row_with_coordinates_still_wins(self, db):
        db.add(City(name_he="חיפה", lat=1.5, lng=2.5))
        db.commit()
        assert city_centroid(db, "חיפה") == (1.5, 2.5)

    def test_unknown_town_is_still_none(self, db):
        assert city_centroid(db, "כפר שאינו בשום רשימה") is None

    def test_failed_geocodes_stand_where_the_second_list_says(self, db):
        # Dropped at import: «עטרת» geocoded to Los Angeles, «אדורה» was one of
        # 85 settlements stacked on a single Negev point. Filled 25/12/2026.
        _near(city_centroid(db, "עטרת"), 32.000, 35.176)
        _near(city_centroid(db, "אדורה"), 31.551, 35.016)

    def test_names_shared_with_a_street_or_a_village_were_misplaced(self, db):
        # Up to 146 km off until 25/12/2026; found against the second list.
        _near(city_centroid(db, "טמרה"), 32.847, 35.205)
        _near(city_centroid(db, "טמרה (יזרעאל)"), 32.635, 35.403)
        _near(city_centroid(db, "כרמל"), 31.427, 35.184)
        _near(city_centroid(db, "ארגמן"), 32.172, 35.523)
        _near(city_centroid(db, "יקיר"), 32.149, 35.114)

    def test_every_town_the_site_offers_has_a_point(self, db):
        quarters = {"פלורנטין", "נווה צדק", "יפו", "הצפון הישן", "רמת אביב", "רחביה"}
        quarters |= {"בקעה", "קטמון", "מושבת הגרמנים", "מרכז העיר", "נווה שאנן"}
        quarters |= {"הדר הכרמל", "רמת הנשיא"}
        lost = [c for c in ISRAEL_CITIES if not city_centroid(db, c)]
        assert set(lost) <= quarters, "a business that names only its town gets no pin"


class TestUnreadableFile:
    def test_missing_file_degrades_to_none_and_is_not_cached(
        self, db, monkeypatch, caplog
    ):
        cc._load_bundled.cache_clear()
        monkeypatch.setattr(
            cc, "_COORDS_FILE", Path("/nonexistent/city_coordinates.json")
        )
        with caplog.at_level("ERROR"):
            assert city_centroid(db, "חיפה") is None
        assert "unreadable" in caplog.text
        # The failure was not cached: once the file is back, the next call reads it.
        monkeypatch.setattr(cc, "_COORDS_FILE", DATA)
        _near(city_centroid(db, "חיפה"), 32.819, 34.998)
        cc._load_bundled.cache_clear()


class TestBundledFileShape:
    def test_every_entry_is_inside_israel(self):
        cities = json.loads(DATA.read_text(encoding="utf-8"))["cities"]
        assert len(cities) == 1258, (
            "the import's count — a truncated file must fail here"
        )
        assert "זכרון יעקב" in cities and "ירושלים" in cities
        outside = {
            n: v
            for n, v in cities.items()
            if not (29.4 < v[0] < 33.4 and 34.2 < v[1] < 35.95)
        }
        assert outside == {}

    def test_no_two_different_places_share_a_point(self):
        # The signature of a failed geocode. Only these pairs — one place, two
        # official rows — may share a point; anything else is a stacked geocode.
        same_place = {
            frozenset({"אשדות יעקב (איחוד)", "אשדות יעקב (מאוחד)"}),
            frozenset({"בן שמן (כפר נוער)", "בן שמן (מושב)"}),
            frozenset({"ח'ואלד", "ח'ואלד (שבט)"}),
            frozenset({"כנרת (מושבה)", "כנרת (קבוצה)"}),
            frozenset({"עין חרוד (איחוד)", "עין חרוד (מאוחד)"}),
            frozenset({"עין הוד", "עין חוד"}),
            frozenset({"פקיעין (בוקייעה)", "פקיעין חדשה"}),
        }
        cities = json.loads(DATA.read_text(encoding="utf-8"))["cities"]
        groups = defaultdict(set)
        for name, v in cities.items():
            groups[tuple(v)].add(name)
        stacked = [
            g for g in groups.values() if len(g) > 1 and frozenset(g) not in same_place
        ]
        assert stacked == []


class TestRegistrationWithoutSeededCoordinates:
    def test_town_only_registration_is_pinned_and_passes_the_gate(self, client, db):
        db.add(City(name_he="זכרון יעקב", lat=None, lng=None))
        db.commit()
        cat = make_category(db, name="קטגוריה-2669")
        consumer = make_user(db, email="meh2669@example.com", role="consumer")
        resp = client.post(
            "/auth/register/producer",
            json={
                "producer_name": "משק בלי כתובת",
                "category_ids": [cat.id],
                "primary_contact_method": "whatsapp",
                "phone": "0501234567",
                "declaration_accepted": True,
                "terms_accepted": True,
                "email": "meh2669@example.com",
                "city": "זכרון יעקב",
            },
            headers=auth_header(consumer),
        )
        assert resp.status_code == 200, resp.json()
        db.refresh(consumer)
        (loc,) = (
            db.query(ProducerLocation)
            .filter(ProducerLocation.producer_id == consumer.producer_id)
            .all()
        )
        assert loc.location_precision == "approximate"
        _near((loc.lat, loc.lng), 32.571, 34.953)
        producer = db.query(Producer).filter(Producer.id == consumer.producer_id).one()
        assert MISSING_LOCATION not in submission_missing_items(producer)
