"""MEH-2602: one city, one entry, one stored spelling.

Measured on staging 29/10: GET /cities?q=בנימינה answered «בנימינה» AND
«בנימינה-גבעת עדה» (a live business typed the short name), and the same for
«מודיעין» / «מודיעין-מכבים-רעות» and «תל אביב» / «תל אביב-יפו». A typed
«קריית ש» found nothing, because the official table spells «קרית» with one
yod. And the official names with a qualifier arrive with the parentheses
flipped: «יקנעם )מושבה(».

Behaviour through the endpoints and the ORM (ADR-032 §3.6).

DISCRIMINATION: against the pre-2602 tree the alias, «קריית», parentheses,
write-canonical and old-row-filter cases are red (two בנימינה rows; []; the
flipped name; the short name stored as typed; the old row missed by the
official-name filter). The two controls pass on both trees.
"""

import pytest
from sqlalchemy import text

from tests.conftest import auth_header, make_producer, make_user
from tests.test_meh2109_mcp_activities import (
    _event,
    _experience,
    _group_buy,
    _host,
    _ok,
)

BENYAMINA = "בנימינה-גבעת עדה"


def _seed_official(db, names):
    from app.models.models import City

    for n in names:
        db.add(City(name_he=n))
    db.commit()


def _store_raw_city(db, producer, city):
    """A row written before canonical_city existed — bypasses the ORM hook."""
    db.execute(
        text("UPDATE producers SET city = :c WHERE id = :i"),
        {"c": city, "i": producer.id},
    )
    db.commit()


def test_alias_and_official_name_are_one_entry(client, db):
    _seed_official(db, [BENYAMINA])
    old = make_producer(db, name="מאפייה ותיקה")
    _store_raw_city(db, old, "בנימינה")

    names = client.get("/cities", params={"q": "בנימינה"}).json()

    assert names == [BENYAMINA]


def test_kiryat_with_two_yods_finds_the_official_one_yod_name(client, db):
    _seed_official(db, ["קרית שמונה", "קרית גת"])

    names = client.get("/cities", params={"q": "קריית ש"}).json()

    assert names == ["קריית שמונה"]


def test_flipped_parentheses_are_repaired(client, db):
    _seed_official(db, ["יקנעם )מושבה(", "יקנעם עילית"])

    names = client.get("/cities", params={"q": "יקנעם"}).json()

    assert "יקנעם (מושבה)" in names
    assert not any(")" in n.split("(")[0] for n in names)


def test_a_new_write_is_stored_in_the_official_spelling(db):
    producer = make_producer(db, name="עסק חדש", city="בנימינה")
    db.refresh(producer)

    assert producer.city == BENYAMINA


def test_official_name_filter_finds_a_row_saved_with_the_short_name(client, db):
    old = make_producer(db, name="מאפייה ותיקה")
    _store_raw_city(db, old, "בנימינה")
    make_producer(db, name="עסק בחדרה", city="חדרה")

    resp = client.get("/producers", params={"city": BENYAMINA})

    assert [p["name"] for p in resp.json()] == ["מאפייה ותיקה"]


def test_control_unknown_city_is_stored_as_typed(db):
    producer = make_producer(db, name="עסק בכפר", city="כפר קטן")
    db.refresh(producer)

    assert producer.city == "כפר קטן"


def test_control_ambiguous_short_name_is_left_alone(db):
    """«יקנעם» could be the moshava or the town — never guessed."""
    producer = make_producer(db, name="עסק ביקנעם", city="יקנעם")
    db.refresh(producer)

    assert producer.city == "יקנעם"


# --- Events, workshops and group buys: the same rule as businesses ----------


def _activity(db, kind, city):
    producer = make_producer(db, name="מאפיית הכפר", city=city)
    if kind == "events":
        return _event(db, producer, "יום פתוח", city=city)
    if kind == "group-buys":
        return _group_buy(db, producer, "קמח", city=city)
    return _experience(db, _host(db, producer, "host@example.com"), "סדנה", city=city)


@pytest.mark.parametrize("kind", ["events", "experiences", "group-buys"])
class TestActivitiesUseOneSpelling:
    def test_a_new_one_is_stored_in_the_official_spelling(self, db, kind):
        row = _activity(db, kind, "בנימינה")
        db.refresh(row)
        assert row.city == BENYAMINA

    @pytest.mark.parametrize("stored", ["בנימינה", BENYAMINA])
    @pytest.mark.parametrize("asked", ["בנימינה", BENYAMINA])
    def test_either_spelling_finds_it(self, client, db, kind, stored, asked):
        row = _activity(db, kind, "חדרה")
        # A row written before the rule keeps the spelling it was typed in.
        db.execute(
            text(f"UPDATE {row.__tablename__} SET city = :c WHERE id = :i"),
            {"c": stored, "i": row.id},
        )
        db.commit()
        tool = f"search_{kind.replace('-', '_')}"

        listed = client.get(f"/{kind}", params={"city": asked}).json()
        by_tool = _ok(client, tool, {"city": asked})["results"]

        assert [r["id"] for r in listed] == [str(row.id)]
        assert len(by_tool) == 1
        assert client.get(f"/{kind}", params={"city": "חדרה"}).json() == []


# --- Everywhere else a town is compared: one town, however it is spelled ----

PETAH = "פתח תקווה"  # the official spelling
PETAH_TYPED = "פתח תקוה"


@pytest.mark.parametrize("typed", ["בנימינה", BENYAMINA])
@pytest.mark.parametrize("added", ["בנימינה", BENYAMINA])
class TestToldWhenABusinessComes:
    def test_the_favourites_alert_reaches_the_town(self, typed, added):
        from app.models.models import User
        from app.services.alert_sends import _matched_target_cities, _normalize_targets

        assert _matched_target_cities(
            User(city=typed), _normalize_targets([added])
        ) == [added]

    @pytest.mark.parametrize("old_row", [False, True])
    def test_the_waiting_list_mail_goes_out(
        self, client, db, monkeypatch, typed, added, old_row
    ):
        from app.data.cities import city_key
        from app.services import delivery_waitlist as svc

        sent = []
        monkeypatch.setattr(svc, "send_email", lambda to, *a, **k: sent.append(to))
        producer = make_producer(db, name="מאפיית הכפר")
        url = f"/producers/{producer.id}/delivery-waitlist"
        body = {"email": "dana@example.com", "city": typed}
        assert client.post(url, json=body).status_code == 201
        if old_row:  # written before the alias was folded into the key
            db.execute(
                text("UPDATE delivery_waitlist SET city_key = :k"),
                {"k": city_key(typed)},
            )
            db.commit()
        # The other spelling is the same request, not a second one.
        again = client.post(url, json={**body, "city": added})
        assert again.json()["status"] == "exists"

        svc.notify_cities(db, producer.id, [added])

        assert sent == ["dana@example.com"]


def _lead(db, city):
    from app.models.admin_ops import OutreachLead

    lead = OutreachLead(name="מאפיית הלחם", city=city, status="new")
    db.add(lead)
    db.commit()
    return lead


@pytest.mark.parametrize("stored", [PETAH_TYPED, PETAH])
@pytest.mark.parametrize("asked", [PETAH_TYPED, PETAH])
class TestAdminFindsTheTown:
    def test_the_same_lead_is_not_added_twice(self, db, stored, asked):
        from app.services.outreach_leads import existing_lead
        from app.routers.business_suggestions import _find_existing_lead, _norm

        lead = _lead(db, stored)

        assert existing_lead(db, lead.name, asked).id == lead.id
        assert _find_existing_lead(db, _norm(lead.name), _norm(asked)).id == lead.id
        assert existing_lead(db, lead.name, "חדרה") is None
        assert existing_lead(db, lead.name, None) is None

    def test_the_lead_list_filter(self, client, db, stored, asked):
        _lead(db, stored)
        admin = auth_header(make_user(db, email="a@example.com", role="admin"))

        def names(city):
            r = client.get("/admin/outreach", params={"city": city}, headers=admin)
            return [row["name"] for row in r.json()]

        assert names(asked) == ["מאפיית הלחם"]
        assert names("פתח") == ["מאפיית הלחם"]  # part of a name still finds it
        assert names("חדרה") == []

    def test_the_business_search(self, client, db, stored, asked):
        producer = make_producer(db, name="מאפיית הלחם")
        db.execute(
            text("UPDATE producers SET city = :c WHERE id = :i"),
            {"c": stored, "i": producer.id},
        )
        db.commit()
        admin = auth_header(make_user(db, email="a@example.com", role="admin"))

        r = client.get("/admin/producers", params={"search": asked}, headers=admin)

        assert [row["id"] for row in r.json()] == [str(producer.id)]


def test_a_lead_with_no_town_matches_only_a_lead_with_no_town(db):
    from app.services.outreach_leads import existing_lead

    lead = _lead(db, None)

    assert existing_lead(db, lead.name, "").id == lead.id
    assert existing_lead(db, lead.name, PETAH) is None


def test_two_spellings_are_the_same_pickup_town(db):
    from fastapi import HTTPException

    from app.models.models import ProducerLocation
    from app.services.same_town_label import reject_same_city_without_label

    producer = make_producer(db, name="מאפיית הלחם")
    db.add(ProducerLocation(producer_id=producer.id, kind="branch", city=PETAH))
    db.commit()

    with pytest.raises(HTTPException) as refused:
        reject_same_city_without_label(db, producer.id, PETAH_TYPED, None)
    assert refused.value.status_code == 422


def test_the_chat_answers_yes_for_either_spelling():
    from types import SimpleNamespace as Row

    from app.services.chat_business_context import _delivers_to

    listed = Row(
        offers_delivery=True,
        delivery_nationwide=False,
        delivery_areas=[Row(city="בנימינה")],
        delivery_excluded_cities=[],
    )
    nationwide = Row(
        offers_delivery=True,
        delivery_nationwide=True,
        delivery_areas=[],
        delivery_excluded_cities=["בנימינה"],
    )

    assert _delivers_to(listed, BENYAMINA) is True
    assert _delivers_to(nationwide, BENYAMINA) is False
