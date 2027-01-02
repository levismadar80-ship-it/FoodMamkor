"""MEH-3326: a business's consent to a post on Mehamakor's Instagram/Facebook.

Four places set it: registration and the claim page (a ticked box only), the
owner's «עריכה» toggle, and the admin (a «כן» over WhatsApp). Turning it off
cancels a queued post and leaves a published one alone.
"""

from datetime import datetime, timedelta, timezone

import pytest

from app.models import Producer
from app.models.social_posts import SocialPost
from conftest import (
    auth_header,
    make_producer,
    make_user,
    valid_producer_register_payload,
)

ME = "/producers/me/social-consent"
NOON = datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc)


def _owner(db, **kw):
    p = make_producer(db, **kw)
    u = make_user(db, email=f"owner-{p.id.hex[:6]}@example.com", role="producer")
    u.producer_id = p.id
    u.is_producer = True
    db.commit()
    return p, u


def _post(db, p, *, status="queued", at=NOON, **extra):
    row = SocialPost(
        producer_id=p.id,
        status=status,
        scheduled_for=at,
        image_url="https://res.cloudinary.com/x/a.jpg",
        caption="בית עסק חדש במהמקור",
        consent_at=NOON - timedelta(days=1),
        **extra,
    )
    db.add(row)
    db.commit()
    return row


def _consent(db, producer_id):
    db.expire_all()
    p = db.get(Producer, producer_id)
    return p.social_consent_at, p.social_consent_source


# --- registration -------------------------------------------------------------


@pytest.fixture
def _quiet_register(monkeypatch):
    import app.routers.auth as auth_mod
    import app.routers.auth_register_producer as reg

    monkeypatch.setattr(reg, "notify_producer_registered", lambda *a, **k: None)
    monkeypatch.setattr(auth_mod, "_send_welcome_email", lambda *a, **k: None)
    monkeypatch.setattr(reg, "_send_welcome_email", lambda *a, **k: None)


@pytest.mark.parametrize(
    "extra, source",
    [
        ({"social_consent": True}, "register"),
        ({"social_consent": False}, None),
        ({}, None),
    ],
    ids=["ticked", "unticked", "absent"],
)
def test_registration_stores_consent_only_when_ticked(
    client, db, _quiet_register, extra, source
):
    body = (
        valid_producer_register_payload()
        | {
            "email": "reg-3326@example.com",
            "producer_name": "בית הבדיקה",
            "phone": "0501234567",
        }
        | extra
    )
    r = client.post("/auth/register/producer", json=body)
    assert r.status_code == 200, r.text
    p = db.query(Producer).filter(Producer.name == "בית הבדיקה").one()
    at, got = _consent(db, p.id)
    assert got == source
    assert (at is not None) == (source is not None)


# --- claim --------------------------------------------------------------------


@pytest.fixture
def _quiet_claim(monkeypatch):
    for name in (
        "notify_producer_registered",
        "score_producer",
        "notify_admin_draft_claimed",
        "send_welcome_email",
    ):
        monkeypatch.setattr(f"app.services.draft_claimed_sends.{name}", lambda *a, **k: None)


def _claim(client, db, p, *, ticked):
    admin = make_user(db, email="admin-3326@example.com", role="admin")
    r = client.post(f"/admin/producers/{p.id}/claim-link", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    code = r.json()["url"].rsplit("/", 1)[1]
    owner = make_user(db, email="claimer-3326@example.com")
    body = {"token": code, "declaration_accepted": True, "terms_accepted": True}
    if ticked is not None:
        body["social_consent"] = ticked
    r = client.post("/producer-claim", json=body, headers=auth_header(owner))
    assert r.status_code == 200, r.text


def test_a_ticked_claim_turns_consent_on(client, db, _quiet_claim):
    p = make_producer(db, status="draft")
    _claim(client, db, p, ticked=True)
    assert _consent(db, p.id)[1] == "claim"


def test_an_unticked_claim_stores_nothing(client, db, _quiet_claim):
    p = make_producer(db, status="draft")
    _claim(client, db, p, ticked=False)
    assert _consent(db, p.id) == (None, None)


def test_an_unticked_claim_keeps_the_whatsapp_consent(client, db, _quiet_claim):
    p = make_producer(db, status="draft")
    p.social_consent_at = NOON
    p.social_consent_source = "whatsapp_admin"
    db.commit()
    _claim(client, db, p, ticked=False)
    assert _consent(db, p.id)[1] == "whatsapp_admin"


# --- the owner's toggle ------------------------------------------------------


def test_owner_turns_consent_on_and_reads_it_back(client, db):
    p, u = _owner(db)
    r = client.put(ME, json={"on": True}, headers=auth_header(u))
    assert r.status_code == 200, r.text
    assert r.json()["on"] is True
    assert r.json()["source"] == "dashboard"
    got = client.get(ME, headers=auth_header(u)).json()
    assert got["on"] is True
    assert got["queued_post"] is False


def test_turning_on_again_keeps_the_first_consent(client, db):
    p, u = _owner(db)
    p.social_consent_at = NOON
    p.social_consent_source = "register"
    db.commit()
    client.put(ME, json={"on": True}, headers=auth_header(u))
    at, source = _consent(db, p.id)
    assert source == "register"
    assert at == NOON


def test_turning_off_cancels_the_queued_post(client, db):
    p, u = _owner(db)
    p.social_consent_at = NOON
    p.social_consent_source = "register"
    db.commit()
    row = _post(db, p)
    assert client.get(ME, headers=auth_header(u)).json()["queued_post"] is True

    r = client.put(ME, json={"on": False}, headers=auth_header(u))
    assert r.status_code == 200, r.text
    assert r.json() == {"on": False, "source": None, "at": None, "queued_post": False}
    db.expire_all()
    assert db.get(SocialPost, row.id).status == "cancelled"
    assert _consent(db, p.id) == (None, None)


def test_turning_off_leaves_a_published_post_alone(client, db):
    p, u = _owner(db)
    p.social_consent_at = NOON
    p.social_consent_source = "register"
    db.commit()
    row = _post(db, p, status="published", published_at=NOON, published_via="meta")
    client.put(ME, json={"on": False}, headers=auth_header(u))
    db.expire_all()
    assert db.get(SocialPost, row.id).status == "published"


def test_turning_off_touches_only_this_business(client, db):
    p, u = _owner(db, name="אחת")
    other = make_producer(db, name="שתיים")
    row = _post(db, other, at=NOON + timedelta(days=1))
    client.put(ME, json={"on": False}, headers=auth_header(u))
    db.expire_all()
    assert db.get(SocialPost, row.id).status == "queued"
    # and the post of another business is not shown to her as her own
    assert client.get(ME, headers=auth_header(u)).json()["queued_post"] is False


def test_toggle_needs_a_signed_in_owner(client, db):
    assert client.put(ME, json={"on": True}).status_code == 401
    shopper = make_user(db, email="shopper-3326@example.com")
    assert (
        client.put(ME, json={"on": True}, headers=auth_header(shopper)).status_code
        == 403
    )


# --- admin ---------------------------------------------------------------------


def test_admin_records_a_whatsapp_yes(client, db):
    p = make_producer(db)
    admin = make_user(db, email="admin2-3326@example.com", role="admin")
    r = client.put(
        f"/admin/producers/{p.id}/social-consent",
        json={"on": True},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert _consent(db, p.id)[1] == "whatsapp_admin"


def test_only_an_admin_records_consent_for_a_business(client, db):
    p = make_producer(db)
    _, owner = _owner(db, name="אחרת")
    r = client.put(
        f"/admin/producers/{p.id}/social-consent",
        json={"on": True},
        headers=auth_header(owner),
    )
    assert r.status_code == 403
    assert _consent(db, p.id) == (None, None)


def test_admin_off_cancels_the_queued_post(client, db):
    p, _ = _owner(db, name="עם פוסט")
    p.social_consent_at = NOON - timedelta(days=2)
    p.social_consent_source = "claim"
    db.commit()
    row = _post(db, p)
    admin = make_user(db, email="admin3-3326@example.com", role="admin")
    r = client.put(
        f"/admin/producers/{p.id}/social-consent",
        json={"on": False},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert _consent(db, p.id) == (None, None)
    assert db.get(SocialPost, row.id).status == "cancelled"


def test_admin_unknown_business_is_a_hebrew_404(client, db):
    admin = make_user(db, email="admin4-3326@example.com", role="admin")
    r = client.put(
        "/admin/producers/00000000-0000-4000-8000-000000000000/social-consent",
        json={"on": True},
        headers=auth_header(admin),
    )
    assert r.status_code == 404
    assert r.json()["detail"]["message"] == "בית עסק לא נמצא"


def test_admin_route_needs_a_signed_in_admin(client, db):
    p = make_producer(db)
    r = client.put(f"/admin/producers/{p.id}/social-consent", json={"on": True})
    assert r.status_code == 401
    assert _consent(db, p.id) == (None, None)


# --- a logged-in account that upgrades to a business (MEH-143 path) -------------


def test_upgrade_registration_stores_a_ticked_consent(client, db, _quiet_register):
    shopper = make_user(db, email="upgrade-3326@example.com", role="consumer")
    body = valid_producer_register_payload() | {
        "email": "upgrade-3326@example.com",
        "producer_name": "בית השדרוג",
        "phone": "0501234567",
        "social_consent": True,
    }
    r = client.post("/auth/register/producer", json=body, headers=auth_header(shopper))
    assert r.status_code == 200, r.text
    p = db.query(Producer).filter(Producer.name == "בית השדרוג").one()
    assert _consent(db, p.id)[1] == "register"


# --- a business that changes hands (MEH-3256 detach) ----------------------------


def test_detaching_the_owner_clears_consent_and_cancels_the_queue(client, db):
    from unittest import mock

    from app.routers import producer_owner_detach as pod

    p, owner = _owner(db, name="עובר ידיים")
    p.social_consent_at = NOON - timedelta(days=2)
    p.social_consent_source = "dashboard"
    db.commit()
    queued = _post(db, p)
    published = _post(
        db,
        p,
        status="published",
        at=NOON - timedelta(days=1),
        published_via="metricool",
        published_at=NOON - timedelta(days=1),
    )
    admin = make_user(db, email="admin5-3326@example.com", role="admin")
    with mock.patch.object(pod, "send_owner_detached_email", lambda *a, **k: None):
        r = client.post(
            f"/admin/producers/{p.id}/detach-owner",
            json={"confirm_name": p.name, "expected_owner_user_id": str(owner.id)},
            headers=auth_header(admin),
        )
    assert r.status_code == 200, r.text
    assert _consent(db, p.id) == (None, None), "the next owner must say yes herself"
    assert db.get(SocialPost, queued.id).status == "cancelled"
    assert db.get(SocialPost, published.id).status == "published"
