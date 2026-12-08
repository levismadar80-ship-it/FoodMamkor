"""MEH-4476 — «בלי תעודת כשרות».

The owner alone says her business has no kashrut certificate. It is never a
tag on the page; it feeds ?no_kashrut_certificate=true, the row's
`no_kashrut_certificate` (the chip count and her switch) and the AI apps'
three answers. A verified certificate wins, and approving one clears it.
"""

from datetime import timedelta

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
        "/producers/me/kashrut-none", json={"declared": declared}, headers=auth_header(user)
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
        assert client.put("/producers/me/kashrut-none", json={"declared": True}).status_code == 401
        consumer = make_user(db, role="consumer", email="c4476@example.com", email_verified=True)
        r = _say(client, consumer)
        assert r.status_code == 403

    def test_the_owner_payload_cannot_set_it(self, client, db):
        # Only the dedicated route writes it: the general PUT ignores the field.
        user, producer = _owner(db, "מאפייה", "d4476@example.com")
        client.put(
            "/producers/me",
            json={"kashrut_none_declared_at": utc_now().isoformat()},
            headers=auth_header(user),
        )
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
        rows = {p["name"]: p["no_kashrut_certificate"] for p in client.get("/producers").json()}
        assert rows == {"אמרה שאין": True, "לא אמרה": False}
        # The date itself is never sent out.
        assert all("kashrut_none_declared_at" not in p for p in client.get("/producers").json())

    def test_absent_or_false_filters_nothing(self, client, db):
        user, _ = _owner(db, "אמרה שאין", "g4476@example.com")
        _say(client, user)
        _owner(db, "לא אמרה", "h4476@example.com")
        assert _names(client)[0] == ["אמרה שאין", "לא אמרה"]
        assert _names(client, no_kashrut_certificate="false")[0] == ["אמרה שאין", "לא אמרה"]

    def test_a_verified_certificate_wins_and_clears_it(self, client, db):
        user, producer = _owner(db, "קיבלה תעודה", "i4476@example.com")
        _say(client, user)
        apply_badge(producer, "rabanut", israel_today() + timedelta(days=200), utc_now())
        db.commit()
        db.refresh(producer)
        assert producer.kashrut_none_declared_at is None
        assert _names(client, no_kashrut_certificate="true")[0] == []
        assert _names(client, kosher="true")[0] == ["קיבלה תעודה"]

    def test_a_stale_statement_beside_a_current_certificate_is_not_kept(self, client, db):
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
        for bad in ({"no_kashrut_certificate": "yes"}, {"no_kashrut_certificate": True, "kosher": True}):
            try:
                search_businesses(db, bad)
            except ToolInputError:
                continue
            raise AssertionError(f"not refused: {bad}")
