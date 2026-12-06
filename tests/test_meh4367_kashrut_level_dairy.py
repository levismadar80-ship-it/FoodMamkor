"""MEH-4367 — «מהדרין ומעלה» and «חלבי · בשרי · פרווה».

Both narrow VERIFIED kashrut only (חוק איסור הונאה בכשרות, MEH-986): the level
reads admin-granted badges, and the dairy mark is the owner's declaration,
which never makes an unverified business match.
"""

from datetime import timedelta

from app.utils.clock import utc_now
from tests.conftest import make_producer


def _kosher(db, name, badges, *, dairy=None, verified=True, expired=False):
    p = make_producer(db, name=name, city="חיפה")
    p.kashrut_badges = badges
    p.kashrut_dairy = dairy
    if verified:
        p.kashrut_verified_at = utc_now()
        p.kashrut_expires_at = utc_now() + timedelta(days=-1 if expired else 90)
    db.commit()
    return p


def _names(client, **params):
    r = client.get("/producers", params=params)
    assert r.status_code == 200, r.text
    return sorted(p["name"] for p in r.json())


class TestMehadrinAndAbove:
    def test_mehadrin_and_badatz_match_rabanut_does_not(self, client, db):
        _kosher(db, "מהדרין", ["mehadrin"])
        _kosher(db, "בדץ", ["badatz", "rabanut"])
        _kosher(db, "רבנות", ["rabanut"])
        assert _names(client, kosher_level="mehadrin") == ["בדץ", "מהדרין"]
        # The count query carries the same condition (X-Total-Count).
        r = client.get("/producers", params={"kosher_level": "mehadrin"})
        assert r.headers["X-Total-Count"] == "2"

    def test_an_unverified_or_expired_badge_never_matches(self, client, db):
        _kosher(db, "לא מאומת", ["mehadrin"], verified=False)
        _kosher(db, "פג תוקף", ["mehadrin"], expired=True)
        assert _names(client, kosher_level="mehadrin") == []

    def test_one_result(self, client, db):
        _kosher(db, "מהדרין", ["mehadrin"])
        _kosher(db, "רבנות", ["rabanut"])
        assert _names(client, kosher_level="mehadrin") == ["מהדרין"]

    def test_an_unknown_level_is_refused(self, client, db):
        assert client.get("/producers", params={"kosher_level": "x"}).status_code == 422


class TestDairy:
    def test_dairy_meat_parve_each_narrow_verified_kashrut(self, client, db):
        _kosher(db, "מחלבה", ["rabanut"], dairy="dairy")
        _kosher(db, "קצביה", ["rabanut"], dairy="meat")
        _kosher(db, "מאפייה", ["mehadrin"], dairy="parve")
        _kosher(db, "מאפייה 2", ["rabanut"], dairy="parve")
        assert _names(client, kashrut_dairy="dairy") == ["מחלבה"]
        assert _names(client, kashrut_dairy="parve") == ["מאפייה", "מאפייה 2"]
        assert _names(client, kashrut_dairy="parve", kosher_level="mehadrin") == [
            "מאפייה"
        ]

    def test_a_declaration_without_verified_kashrut_never_matches(self, client, db):
        _kosher(db, "הצהרה בלבד", [], dairy="dairy", verified=False)
        _kosher(db, "פג תוקף", ["rabanut"], dairy="dairy", expired=True)
        assert _names(client, kashrut_dairy="dairy") == []

    def test_the_kosher_chip_alone_is_unchanged(self, client, db):
        _kosher(db, "מחלבה", ["rabanut"], dairy="dairy")
        _kosher(db, "ללא סימון", ["rabanut"])
        assert _names(client, kosher="true") == ["ללא סימון", "מחלבה"]

    def test_an_unknown_value_is_refused(self, client, db):
        assert (
            client.get("/producers", params={"kashrut_dairy": "x"}).status_code == 422
        )

    def test_the_page_carries_the_mark(self, client, db):
        p = _kosher(db, "מחלבה", ["rabanut"], dairy="dairy")
        body = client.get(f"/producers/{p.id}").json()
        assert body["kashrut_dairy"] == "dairy"
