"""MEH-4077 — the duplicate-business check on the two paths MEH-3884 left.

MEH-3884 put one identity check behind signup and submit-for-review, and
MEH-3921 behind the admin «new business» form. Two ways remained for a business
to look like another one without the admin hearing of it:

* POST /producers — any signed-in user with a verified email creates a draft;
* PUT /producers/me — an owner types a new phone / website / Instagram … that
  belongs to another business (Farmerim, 26/11, was a phone).

Both now queue the same single admin email. Neither blocks the caller.
"""

import pytest

from app.services.business_identity import PHONE, WEBSITE
from conftest import auth_header, make_category, make_producer, make_user

FARMERIM_PHONE = "0525551234"


@pytest.fixture
def admin_alerts(monkeypatch):
    sent = []
    monkeypatch.setattr(
        "app.services.draft_merge_emails.notify_admin_identity_matches",
        lambda new, matches, moment, test_cause=False: sent.extend(
            (new, m.name, m.reasons, moment) for m in matches
        ),
    )
    return sent


def _existing(db, *, name="Farmerim", phone=FARMERIM_PHONE, website=None):
    biz = make_producer(db, name=name, status="draft")
    biz.phone = phone
    biz.website = website
    db.commit()
    return biz


def _owner(db, *, phone="0509990000", name="משק אחר"):
    biz = make_producer(db, name=name, status="approved")
    biz.phone = phone
    user = make_user(db, role="producer")
    user.producer_id = biz.id
    user.is_producer = True
    db.commit()
    return user, biz


# --- POST /producers ------------------------------------------------------------


def _create(client, db, phone):
    user = make_user(db, email="creator@example.com")
    cat = make_category(db)
    body = {
        "name": "פרמרים",
        "city": "תל אביב",
        "phone": phone,
        "category_ids": [cat.id],
    }
    return client.post("/producers", json=body, headers=auth_header(user))


def test_create_with_an_existing_phone_still_creates_and_alerts(
    client, db, admin_alerts
):
    _existing(db)
    r = _create(client, db, "052-555-1234")
    assert r.status_code == 201, r.text
    assert admin_alerts == [("פרמרים", "Farmerim", [PHONE], "create")]


def test_create_with_a_new_phone_sends_nothing(client, db, admin_alerts):
    _existing(db)
    r = _create(client, db, "0541234567")
    assert r.status_code == 201, r.text
    assert admin_alerts == []


def test_a_failed_lookup_never_fails_the_create(client, db, admin_alerts, monkeypatch):
    _existing(db)

    def boom(*_a, **_k):
        raise RuntimeError("db down")

    monkeypatch.setattr("app.services.business_identity.matches_for_producer", boom)
    r = _create(client, db, FARMERIM_PHONE)
    assert r.status_code == 201, r.text
    assert admin_alerts == []


# --- PUT /producers/me ------------------------------------------------------------


def _put(client, user, body):
    return client.put("/producers/me", json=body, headers=auth_header(user))


def test_owner_typing_another_business_phone_alerts(client, db, admin_alerts):
    _existing(db)
    user, _ = _owner(db)
    r = _put(client, user, {"phone": FARMERIM_PHONE})
    assert r.status_code == 200, r.text
    assert admin_alerts == [("משק אחר", "Farmerim", [PHONE], "edit")]


def test_the_second_phone_counts_too(client, db, admin_alerts):
    _existing(db)
    user, _ = _owner(db)
    r = _put(client, user, {"secondary_phone": FARMERIM_PHONE})
    assert r.status_code == 200, r.text
    assert [a[1] for a in admin_alerts] == ["Farmerim"]


def test_a_match_that_already_existed_is_not_emailed_again(client, db, admin_alerts):
    """Same phone as Farmerim before the save; the save changes only the
    website. The admin was told about this pair when it began; one more email
    per save would be noise."""
    _existing(db)
    user, _ = _owner(db, phone=FARMERIM_PHONE)
    r = _put(client, user, {"website": "https://example.com/other"})
    assert r.status_code == 200, r.text
    assert admin_alerts == []


def test_a_new_match_beside_an_old_one_names_only_the_new(client, db, admin_alerts):
    _existing(db)
    _existing(
        db, name="חוות האתר", phone="0531112222", website="https://site.example.com"
    )
    user, _ = _owner(db, phone=FARMERIM_PHONE)
    r = _put(client, user, {"website": "https://site.example.com/"})
    assert r.status_code == 200, r.text
    assert admin_alerts == [("משק אחר", "חוות האתר", [WEBSITE], "edit")]


def test_a_save_without_contact_fields_never_looks(
    client, db, admin_alerts, monkeypatch
):
    _existing(db)
    user, _ = _owner(db, phone=FARMERIM_PHONE)
    calls = []
    monkeypatch.setattr(
        "app.services.business_identity.matched_ids",
        lambda *a, **k: calls.append(a) or (),
    )
    r = _put(client, user, {"description": "תיאור חדש של המשק שלנו"})
    assert r.status_code == 200, r.text
    assert calls == []
    assert admin_alerts == []


def test_a_new_unrelated_phone_sends_nothing(client, db, admin_alerts):
    _existing(db)
    user, _ = _owner(db)
    r = _put(client, user, {"phone": "0547778888"})
    assert r.status_code == 200, r.text
    assert admin_alerts == []


def test_a_failed_lookup_before_the_edit_still_saves(
    client, db, admin_alerts, monkeypatch
):
    """The lookup runs in a savepoint: its failure must not roll back the
    owner's save or the update lock (rule-5a review)."""
    _existing(db)
    user, biz = _owner(db)

    def boom(*_a, **_k):
        raise RuntimeError("db down")

    monkeypatch.setattr("app.services.business_identity.matches_for_producer", boom)
    r = _put(
        client, user, {"phone": "0547778888", "description": "תיאור חדש של המשק שלנו"}
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    assert biz.phone == "0547778888"
    assert admin_alerts == []


# --- PATCH /users/me (the owner's own account) ------------------------------------


def test_owner_account_phone_matching_another_business_alerts(client, db, admin_alerts):
    """A business's identity includes its accounts' phones, so the owner's
    own account phone can make it match another business."""
    _existing(db)
    user, _ = _owner(db)
    r = client.patch(
        "/users/me", json={"phone": FARMERIM_PHONE}, headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    assert [(a[1], a[3]) for a in admin_alerts] == [("Farmerim", "edit")]


def test_a_consumer_changing_her_phone_never_looks(
    client, db, admin_alerts, monkeypatch
):
    _existing(db)
    consumer = make_user(db, email="consumer@example.com")
    calls = []
    monkeypatch.setattr(
        "app.services.business_identity.matched_ids",
        lambda *a, **k: calls.append(a) or (),
    )
    r = client.patch(
        "/users/me", json={"phone": FARMERIM_PHONE}, headers=auth_header(consumer)
    )
    assert r.status_code == 200, r.text
    assert calls == []
    assert admin_alerts == []


def test_a_failed_lookup_keeps_the_callers_transaction_lock(db, monkeypatch):
    """The owner PUT holds a transaction-level advisory lock (MEH-2007) when it
    looks. A failed lookup must roll back only its own savepoint, never the
    caller's transaction, or the lock is released mid-save."""
    from sqlalchemy import text

    from app.services import business_identity

    biz = _existing(db)
    db.execute(text("SELECT pg_advisory_xact_lock(4077)"))

    def boom(*_a, **_k):
        db.execute(text("SELECT 1/0"))  # a real SQL error aborts the transaction

    monkeypatch.setattr(business_identity, "matches_for_producer", boom)
    assert business_identity.matched_ids(db, biz.id) == ()
    held = db.execute(
        text(
            "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' "
            "AND objid = 4077 AND pid = pg_backend_pid()"
        )
    ).scalar()
    assert held == 1
