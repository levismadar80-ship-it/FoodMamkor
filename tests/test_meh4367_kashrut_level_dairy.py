"""MEH-4367 — «מהדרין ומעלה» and «חלבי · בשרי · פרווה».

Both narrow VERIFIED kashrut only (חוק איסור הונאה בכשרות, MEH-986): the level
reads admin-granted badges, and the dairy mark is the owner's declaration,
which never makes an unverified business match.
"""

import uuid
from datetime import timedelta

from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user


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


class TestOnlyBesideVerifiedKashrut:
    """MEH-4379: the public outputs show the mark only beside verified,
    unexpired kashrut; the owner's own output always shows her value."""

    def test_unverified_or_expired_serves_null_on_list_and_page(self, client, db):
        a = _kosher(db, "הצהרה בלבד", [], dairy="dairy", verified=False)
        b = _kosher(db, "פג תוקף", ["rabanut"], dairy="meat", expired=True)
        for p in (a, b):
            assert client.get(f"/producers/{p.id}").json()["kashrut_dairy"] is None
        listed = {
            x["name"]: x["kashrut_dairy"] for x in client.get("/producers").json()
        }
        assert listed == {"הצהרה בלבד": None, "פג תוקף": None}

    def test_verified_and_current_serves_the_value(self, client, db):
        p = _kosher(db, "מאומת", ["rabanut"], dairy="meat")  # expires in 90 days
        assert client.get(f"/producers/{p.id}").json()["kashrut_dairy"] == "meat"
        listed = {x["name"]: x["kashrut_dairy"] for x in client.get("/producers").json()}
        assert listed == {"מאומת": "meat"}

    def test_the_admin_sees_the_raw_value_unverified(self, client, db):
        p = _kosher(db, "הצהרה בלבד", [], dairy="dairy", verified=False)
        admin = make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")
        r = client.get(f"/admin/producers/{p.id}", headers=auth_header(admin))
        assert r.status_code == 200, r.text
        assert r.json()["kashrut_dairy"] == "dairy"

    def test_the_owner_sees_her_own_value_unverified(self, client, db):
        producer, user = _owner(db)
        r = client.put(
            "/producers/me", json={"kashrut_dairy": "parve"}, headers=auth_header(user)
        )
        assert r.status_code == 200
        assert r.json()["kashrut_dairy"] == "parve"
        me = client.get("/producers/me", headers=auth_header(user)).json()
        assert me["kashrut_dairy"] == "parve"
        assert client.get(f"/producers/{producer.id}").json()["kashrut_dairy"] is None


def _owner(db):
    producer = make_producer(db, name="המטבח")
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return producer, user


class TestOwnerSetsIt:
    def test_set_change_and_clear(self, client, db):
        producer, user = _owner(db)

        def put(body):
            return client.put("/producers/me", json=body, headers=auth_header(user))

        assert put({"kashrut_dairy": "meat"}).status_code == 200
        db.refresh(producer)
        assert producer.kashrut_dairy == "meat"
        assert put({"kashrut_dairy": "parve"}).json()["kashrut_dairy"] == "parve"
        assert put({"kashrut_dairy": None}).status_code == 200
        db.refresh(producer)
        assert producer.kashrut_dairy is None

    def test_another_field_leaves_it_alone(self, client, db):
        producer, user = _owner(db)
        client.put(
            "/producers/me", json={"kashrut_dairy": "dairy"}, headers=auth_header(user)
        )
        client.put(
            "/producers/me",
            json={"short_description": "גבינות עיזים מהגליל"},
            headers=auth_header(user),
        )
        db.refresh(producer)
        assert producer.kashrut_dairy == "dairy"

    def test_an_unknown_value_is_refused(self, client, db):
        _producer, user = _owner(db)
        r = client.put(
            "/producers/me", json={"kashrut_dairy": "fish"}, headers=auth_header(user)
        )
        assert r.status_code == 422
