"""A photo-less event shows ONE owner photo everywhere.

Production 08/12/2026 (פרדס בית הראשונים): the business page rotated its
gallery over the event rows in the browser (12/12 → photo 2, 19/12 →
photo 3) while the event page showed the cover (photo 1), so tapping a row
opened a different photo. The pick now lives in the API
(`event_fallback_image`), and the list and the event page read the same
value.
"""

from datetime import date, timedelta

from app.models import Event
from app.services.producer_images import event_fallback_image
from app.utils.clock import israel_today
from conftest import make_producer

P1 = "https://res.cloudinary.com/x/p1.jpg"
P2 = "https://res.cloudinary.com/x/p2.jpg"
P3 = "https://res.cloudinary.com/x/p3.jpg"
SAT = date(2026, 12, 12)


class TestPick:
    def test_no_photos(self):
        assert event_fallback_image(None, SAT) is None
        assert event_fallback_image(["", "  "], SAT) is None

    def test_one_photo_is_used(self):
        assert event_fallback_image([P1], SAT) == P1

    def test_cover_is_skipped_when_there_are_others(self):
        for weeks in range(6):
            assert event_fallback_image([P1, P2, P3], SAT + timedelta(weeks=weeks)) != P1

    def test_weekly_dates_get_consecutive_photos(self):
        picks = [event_fallback_image([P1, P2, P3], SAT + timedelta(weeks=w)) for w in range(4)]
        assert picks[0] != picks[1]
        assert picks[1] != picks[2]
        assert picks[0] == picks[2]

    def test_same_week_same_photo(self):
        # toordinal() // 7 buckets run Sunday to Saturday (the Israeli week):
        # Sun 6/12 and Sat 12/12 2026 share a photo, Sun 13/12 starts the next.
        sun, sat, next_sun = date(2026, 12, 6), date(2026, 12, 12), date(2026, 12, 13)
        assert event_fallback_image([P1, P2, P3], sun) == event_fallback_image([P1, P2, P3], sat)
        assert event_fallback_image([P1, P2, P3], sat) != event_fallback_image([P1, P2, P3], next_sun)

    def test_blank_entries_skipped_and_trimmed(self):
        assert event_fallback_image(["", f" {P2} "], SAT) == P2

    def test_no_date_takes_first_of_pool(self):
        assert event_fallback_image([P1, P2, P3], None) == P2


def _weekly(db, producer, weeks):
    # The next Saturday in Israel time, then one row per week (the admin's
    # «שכפול» makes one row per date, as on production).
    today = israel_today()
    first = today + timedelta(days=(5 - today.weekday()) % 7 or 7)
    rows = []
    for w in range(weeks):
        ev = Event(
            producer_id=producer.id,
            title="קטיף פירות הדר בפרדס",
            event_date=first + timedelta(weeks=w),
            category="קטיף",
            city="ביתן אהרן",
            is_active=True,
        )
        db.add(ev)
        rows.append(ev)
    db.commit()
    return rows


class TestListAndPageAgree:
    def test_list_row_and_event_page_show_the_same_photo(self, client, db):
        producer = make_producer(db)
        producer.images = [P1, P2, P3]
        db.commit()
        rows = _weekly(db, producer, 2)

        listed = {
            e["id"]: e["owner_image_url"]
            for e in client.get(f"/events?producer_id={producer.id}").json()
        }
        for ev in rows:
            page = client.get(f"/events/{ev.id}").json()["owner_image_url"]
            assert page == listed[str(ev.id)]
            assert page in (P2, P3)

    def test_two_weekly_rows_differ(self, client, db):
        producer = make_producer(db)
        producer.images = [P1, P2, P3]
        db.commit()
        a, b = _weekly(db, producer, 2)
        pa = client.get(f"/events/{a.id}").json()["owner_image_url"]
        pb = client.get(f"/events/{b.id}").json()["owner_image_url"]
        assert pa != pb

    def test_organizer_page_rows_match_the_event_page(self, client, db):
        """The organizer page reads `upcoming_events` from its own endpoint;
        each row must carry the photo GET /events/{id} returns."""
        organizer = make_producer(db)
        organizer.kind = "organizer"
        organizer.slug = "pardes-test"
        organizer.images = [P1, P2, P3]
        db.commit()
        rows = _weekly(db, organizer, 2)
        page = client.get("/organizers/pardes-test")
        assert page.status_code == 200
        upcoming = {e["id"]: e["owner_image_url"] for e in page.json()["upcoming_events"]}
        assert set(upcoming) == {str(ev.id) for ev in rows}
        for ev in rows:
            assert upcoming[str(ev.id)] == client.get(f"/events/{ev.id}").json()["owner_image_url"]
