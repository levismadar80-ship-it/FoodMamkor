"""MEH-4476 — «בלי תעודת כשרות».

The owner alone says her business has no kashrut certificate. It is never a
tag on the page; it feeds ?no_kashrut_certificate=true, the row's
`no_kashrut_certificate` (the chip count and her switch) and the AI apps'
three answers. A verified certificate wins, and approving one clears it.
"""

from datetime import timedelta

import pytest

from app.services.kashrut_grant import apply_badge
from app.services.mcp_directory import ToolInputError, search_businesses
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_producer, make_user


def _owner(db, name, email):
    producer = make_producer(db, status="approved", name=name)
    user = make_user(db, role="producer", email=email, email_verified=True)
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return user, producer


def _say(client, user, declared=True):
    return client.put(
        "/producers/me/kashrut-none",
        json={"declared": declared},
        headers=auth_header(user),
    )


def _names(client, **params):
    r = client.get("/producers", params=params)
    assert r.status_code == 200, r.text
    return sorted(p["name"] for p in r.json()), r


class TestOwnerSwitch:
    def test_the_owner_says_it_and_takes_it_back(self, client, db):
        user, producer = _owner(db, "מאפייה", "a4476@example.com")
        r = _say(client, user)
        assert r.status_code == 200, r.text
        assert r.json() == {"no_kashrut_certificate": True}
        db.refresh(producer)
        assert producer.kashrut_none_declared_at is not None
        r = _say(client, user, declared=False)
        assert r.json() == {"no_kashrut_certificate": False}
        db.refresh(producer)
        assert producer.kashrut_none_declared_at is None

    def test_saying_it_again_keeps_the_first_date(self, client, db):
        user, producer = _owner(db, "מאפייה", "b4476@example.com")
        _say(client, user)
        db.refresh(producer)
        first = producer.kashrut_none_declared_at
        _say(client, user)
        db.refresh(producer)
        assert producer.kashrut_none_declared_at == first

    def test_needs_a_signed_in_owner(self, client, db):
        assert (
            client.put(
                "/producers/me/kashrut-none", json={"declared": True}
            ).status_code
            == 401
        )
        consumer = make_user(
            db, role="consumer", email="c4476@example.com", email_verified=True
        )
        r = _say(client, consumer)
        assert r.status_code == 403

    def test_the_owner_payload_cannot_set_it(self, client, db):
        # Only the dedicated route writes it: the general PUT saves a real
        # field and ignores this one.
        user, producer = _owner(db, "מאפייה", "d4476@example.com")
        r = client.put(
            "/producers/me",
            json={
                "kashrut_dairy": "dairy",
                "kashrut_none_declared_at": utc_now().isoformat(),
            },
            headers=auth_header(user),
        )
        assert r.status_code == 200, r.text
        db.refresh(producer)
        assert producer.kashrut_dairy == "dairy"  # control: the PUT did save
        assert producer.kashrut_none_declared_at is None

    def test_admin_edit_cannot_set_or_clear_it(self, client, db):
        user, producer = _owner(db, "מאפייה", "admin-t4476@example.com")
        admin = make_user(
            db, role="admin", email="adm4476@example.com", email_verified=True
        )

        def admin_put(value):
            r = client.put(
                f"/admin/producers/{producer.id}",
                json={
                    "description": "תיאור חדש של העסק",
                    "kashrut_none_declared_at": value,
                },
                headers=auth_header(admin),
            )
            assert r.status_code == 200, r.text
            db.refresh(producer)

        admin_put(utc_now().isoformat())
        assert producer.kashrut_none_declared_at is None  # cannot set
        assert (
            client.put(
                "/producers/me/kashrut-none",
                json={"declared": True},
                headers=auth_header(user),
            ).status_code
            == 200
        )
        db.refresh(producer)
        said = producer.kashrut_none_declared_at
        assert said is not None
        admin_put(None)
        assert producer.kashrut_none_declared_at == said  # cannot clear

    def test_not_a_strict_bool_is_refused(self, client, db):
        user, _ = _owner(db, "מאפייה", "s4476@example.com")
        for bad in ("yes", 1):
            r = client.put(
                "/producers/me/kashrut-none",
                json={"declared": bad},
                headers=auth_header(user),
            )
            assert r.status_code == 422

    def test_not_stored_while_a_certificate_is_current(self, client, db):
        user, producer = _owner(db, "כשרה", "cur4476@example.com")
        apply_badge(
            producer, "rabanut", israel_today() + timedelta(days=30), {}, utc_now()
        )
        db.commit()
        r = _say(client, user)
        assert r.json() == {"no_kashrut_certificate": False}
        db.refresh(producer)
        assert producer.kashrut_none_declared_at is None

    def test_sending_a_certificate_ends_it(self, client, db):
        user, producer = _owner(db, "מאפייה", "req4476@example.com")
        _say(client, user)
        r = client.post(
            "/producers/me/kashrut-request",
            json={
                "badge_code": "rabanut",
                "cert_url": "https://res.cloudinary.com/demo/image/upload/v1/cert.jpg",
            },
            headers=auth_header(user),
        )
        assert r.status_code == 201, r.text
        db.refresh(producer)
        assert producer.kashrut_none_declared_at is None

    def test_detaching_the_owner_ends_it(self, client, db):
        user, producer = _owner(db, "מאפייה לניתוק", "det4476@example.com")
        _say(client, user)
        admin = make_user(
            db, role="admin", email="adm2-4476@example.com", email_verified=True
        )
        r = client.post(
            f"/admin/producers/{producer.id}/detach-owner",
            json={
                "expected_owner_user_id": str(user.id),
                "confirm_name": "מאפייה לניתוק",
            },
            headers=auth_header(admin),
        )
        assert r.status_code == 200, r.text
        db.refresh(producer)
        assert producer.kashrut_none_declared_at is None


class TestFilterAndRow:
    def test_only_said_and_uncertified_are_kept(self, client, db):
        user, _ = _owner(db, "אמרה שאין", "e4476@example.com")
        _say(client, user)
        _owner(db, "לא אמרה", "f4476@example.com")
        names, r = _names(client, no_kashrut_certificate="true")
        assert names == ["אמרה שאין"]
        assert r.headers["X-Total-Count"] == "1"
        rows = {
            p["name"]: p["no_kashrut_certificate"]
            for p in client.get("/producers").json()
        }
        assert rows == {"אמרה שאין": True, "לא אמרה": False}
        # The date itself is never sent out.
        assert all(
            "kashrut_none_declared_at" not in p for p in client.get("/producers").json()
        )

    def test_absent_or_false_filters_nothing(self, client, db):
        user, _ = _owner(db, "אמרה שאין", "g4476@example.com")
        _say(client, user)
        _owner(db, "לא אמרה", "h4476@example.com")
        assert _names(client)[0] == ["אמרה שאין", "לא אמרה"]
        assert _names(client, no_kashrut_certificate="false")[0] == [
            "אמרה שאין",
            "לא אמרה",
        ]

    def test_a_verified_certificate_wins_and_clears_it(self, client, db):
        user, producer = _owner(db, "קיבלה תעודה", "i4476@example.com")
        _say(client, user)
        apply_badge(
            producer, "rabanut", israel_today() + timedelta(days=200), {}, utc_now()
        )
        db.commit()
        db.refresh(producer)
        assert producer.kashrut_none_declared_at is None
        assert _names(client, no_kashrut_certificate="true")[0] == []
        assert _names(client, kosher="true")[0] == ["קיבלה תעודה"]

    def test_a_stale_statement_beside_a_current_certificate_is_not_kept(
        self, client, db
    ):
        # Defensive: if the column were set while a certificate is current
        # (say, an old row), the certificate still wins in both places.
        user, producer = _owner(db, "שתיהן", "j4476@example.com")
        producer.kashrut_verified_at = utc_now()
        producer.kashrut_badges = ["rabanut"]
        producer.kashrut_none_declared_at = utc_now()
        db.commit()
        assert _names(client, no_kashrut_certificate="true")[0] == []
        row = client.get("/producers").json()[0]
        assert row["no_kashrut_certificate"] is False


class TestMcp:
    def test_three_answers(self, client, db):
        user, _ = _owner(db, "אמרה שאין", "k4476@example.com")
        _say(client, user)
        _owner(db, "לא אמרה", "l4476@example.com")
        _, certified = _owner(db, "כשרה", "m4476@example.com")
        certified.kashrut_verified_at = utc_now()
        certified.kashrut_badges = ["rabanut"]
        db.commit()
        out = search_businesses(db, {})
        got = {r["name"]: r["kashrut_certificate"] for r in out["results"]}
        assert got == {"אמרה שאין": "no", "לא אמרה": "unknown", "כשרה": "yes"}

    def test_the_agent_can_filter_and_bad_values_are_refused(self, client, db):
        user, _ = _owner(db, "אמרה שאין", "n4476@example.com")
        _say(client, user)
        _owner(db, "לא אמרה", "o4476@example.com")
        out = search_businesses(db, {"no_kashrut_certificate": True})
        assert [r["name"] for r in out["results"]] == ["אמרה שאין"]
        with pytest.raises(ToolInputError, match="must be true or false"):
            search_businesses(db, {"no_kashrut_certificate": "yes"})
        with pytest.raises(ToolInputError, match="cannot both"):
            search_businesses(db, {"no_kashrut_certificate": True, "kosher": True})

    def test_an_expired_certificate_is_not_listed(self, client, db):
        _, p = _owner(db, "פג תוקף", "exp4476@example.com")
        p.kashrut_verified_at = utc_now() - timedelta(days=400)
        p.kashrut_expires_at = utc_now() - timedelta(days=1)
        p.kashrut_badges = ["rabanut"]
        db.commit()
        card = search_businesses(db, {})["results"][0]
        assert card["kashrut_certificate"] == "unknown"
        assert card["kosher_certificates"] == []


class TestExpiry:
    def test_said_and_expired_is_no_certificate(self, client, db):
        _, p = _owner(db, "אמרה ופג", "se4476@example.com")
        p.kashrut_none_declared_at = utc_now()
        p.kashrut_verified_at = utc_now() - timedelta(days=400)
        p.kashrut_expires_at = utc_now() - timedelta(seconds=5)
        db.commit()
        assert _names(client, no_kashrut_certificate="true")[0] == ["אמרה ופג"]
        assert client.get("/producers").json()[0]["no_kashrut_certificate"] is True
        assert search_businesses(db, {})["results"][0]["kashrut_certificate"] == "no"

    def test_unsaid_and_expired_is_in_neither_filter(self, client, db):
        _, p = _owner(db, "פג ולא אמרה", "ue4476@example.com")
        p.kashrut_verified_at = utc_now() - timedelta(days=400)
        p.kashrut_expires_at = utc_now() - timedelta(seconds=5)
        db.commit()
        assert _names(client, no_kashrut_certificate="true")[0] == []
        assert _names(client, kosher="true")[0] == []

    def test_still_valid_a_minute_ahead_wins(self, client, db):
        _, p = _owner(db, "עוד בתוקף", "va4476@example.com")
        p.kashrut_none_declared_at = utc_now()
        p.kashrut_verified_at = utc_now() - timedelta(days=10)
        p.kashrut_expires_at = utc_now() + timedelta(minutes=1)
        db.commit()
        assert _names(client, no_kashrut_certificate="true")[0] == []
        assert client.get("/producers").json()[0]["no_kashrut_certificate"] is False


class TestNeverSent:
    def test_the_date_is_absent_everywhere_and_the_owner_read_has_the_flag(self, client, db):
        user, producer = _owner(db, "אמרה שאין", "z4476@example.com")
        _say(client, user)
        db.refresh(producer)
        bodies = {
            "list": client.get("/producers").json()[0],
            "detail": client.get(f"/producers/{producer.id}").json(),
            "me": client.get("/producers/me", headers=auth_header(user)).json(),
        }
        for where, body in bodies.items():
            assert "no_kashrut_certificate" in body, (where, str(body)[:200])
            assert "kashrut_none_declared_at" not in body, where
            assert body["no_kashrut_certificate"] is True, where
