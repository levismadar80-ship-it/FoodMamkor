"""MEH-3252 (B4) — account deletion removes the email/phone-keyed rows too.

The privacy policy promises «עם מחיקת חשבון נמחקים כל הנתונים המזוהים
מיידית». Before this fix the WhatsApp inbox, «צרו קשר» messages, the
newsletter list, the delivery waitlist and the suggester fields on outreach
leads kept her email / phone forever, because none of them points at
users.id with a cascade.
"""

from datetime import datetime, timedelta, timezone

import pytest

from conftest import (
    auth_header,
    make_producer,
    make_user,
    valid_user_register_payload,
)
from app.models.producer_staff import ProducerStaff
from app.models.models import (
    ContactMessage,
    DeliveryWaitlistEntry,
    InboundMessage,
    NewsletterPastConsent,
    NewsletterSubscriber,
    OutboundMessage,
    OutreachLead,
    User,
)
from app.auth import create_access_token
from app.models.email_events import EmailLog
from app.services.email_log import address_hash
from app.services.user_phone_verify import TAP_BODY, is_opted_out
from app.utils.clock import utc_now


def _trail(db, *, email, phone_stored, producer, user_id=None):
    db.add(NewsletterSubscriber(email=email))
    # MEH-4467: what she had agreed to before she once left the list.
    agreed = datetime(2026, 1, 1, tzinfo=timezone.utc)
    db.add(
        NewsletterPastConsent(
            email=email, consent_version="ads", given_at=agreed, ended_at=agreed
        )
    )
    db.add(ContactMessage(name="דנה", email=email, message="שאלה על האתר"))
    db.add(
        DeliveryWaitlistEntry(
            producer_id=producer.id,
            city="חדרה",
            city_key="hadera",
            email=email,
            user_id=user_id,
        )
    )
    db.add(InboundMessage(from_phone=phone_stored, body="היי"))
    db.add(OutboundMessage(to_phone=phone_stored, kind="favorite_alert"))
    db.add(
        OutreachLead(
            name="מאפיית הכפר",
            source="community",
            suggested_by_name="דנה",
            suggested_by_email=email,
            suggester_wants_update=True,
        )
    )
    db.commit()


def test_delete_account_erases_contact_trail(client, db):
    user = make_user(db, email="Dana@Example.com", name="דנה כהן")
    user.phone = "050-123-4567"
    db.commit()
    other = make_user(db, email="keep@example.com")
    producer = make_producer(db)
    # Her rows: email in another case, phone in the canonical Meta form.
    _trail(
        db,
        email="dana@example.com",
        phone_stored="972501234567",
        producer=producer,
        user_id=user.id,
    )
    # Another person's rows must survive.
    _trail(
        db,
        email="keep@example.com",
        phone_stored="972529999999",
        producer=producer,
        user_id=other.id,
    )

    r = client.post(
        "/auth/me/delete", json={"password": "Zx7Yp9Mq2Lr4"}, headers=auth_header(user)
    )
    assert r.status_code in (200, 204), r.text
    db.expire_all()

    assert (
        db.query(NewsletterSubscriber).filter_by(email="dana@example.com").count() == 0
    )
    left = [p.email for p in db.query(NewsletterPastConsent)]
    assert left == ["keep@example.com"]
    assert db.query(ContactMessage).filter_by(email="dana@example.com").count() == 0
    assert (
        db.query(DeliveryWaitlistEntry).filter_by(email="dana@example.com").count() == 0
    )
    assert db.query(InboundMessage).filter_by(from_phone="972501234567").count() == 0
    assert db.query(OutboundMessage).filter_by(to_phone="972501234567").count() == 0
    lead = db.query(OutreachLead).filter(OutreachLead.suggested_by_name.is_(None)).one()
    assert lead.suggested_by_email is None
    assert lead.suggester_wants_update is False

    assert (
        db.query(NewsletterSubscriber).filter_by(email="keep@example.com").count() == 1
    )
    assert db.query(ContactMessage).filter_by(email="keep@example.com").count() == 1
    assert (
        db.query(DeliveryWaitlistEntry).filter_by(email="keep@example.com").count() == 1
    )
    assert db.query(InboundMessage).filter_by(from_phone="972529999999").count() == 1
    assert db.query(OutboundMessage).filter_by(to_phone="972529999999").count() == 1
    assert (
        db.query(OutreachLead).filter_by(suggested_by_email="keep@example.com").count()
        == 1
    )


@pytest.mark.parametrize("verified, left", [(False, ["הסר"]), (True, [])])
def test_the_opt_out_of_a_phone_she_never_proved_stays(client, db, verified, left):
    """Any number can be typed on an account. Its holder asked for no more
    messages, and that must outlive an account of someone else."""
    user = make_user(db, email="typed-a-number@example.com")
    user.phone = "0501234567"
    user.phone_verified_at = utc_now() if verified else None
    # The tap on a template's button came after, and is not her last word.
    for body, minutes in (("היי", 9), ("הסר", 5), (TAP_BODY, 1)):
        db.add(
            InboundMessage(
                from_phone="972501234567",
                body=body,
                received_at=utc_now() - timedelta(minutes=minutes),
            )
        )
    db.commit()
    r = client.post(
        "/auth/me/delete", json={"password": "Zx7Yp9Mq2Lr4"}, headers=auth_header(user)
    )
    assert r.status_code in (200, 204), r.text
    assert [row.body for row in db.query(InboundMessage)] == left
    assert is_opted_out(db, "972501234567") is not verified


def test_owner_delete_erases_business_phone_inbox(client, db):
    owner = make_user(db, email="owner3219@example.com", role="producer")
    producer = make_producer(db, name="Doomed Farm 3219")
    owner.producer_id = producer.id
    producer.phone = "0541112222"
    db.commit()
    db.add(InboundMessage(from_phone="972541112222", body="שאלה לעסק"))
    db.commit()

    r = client.post(
        "/auth/me/delete", json={"password": "Zx7Yp9Mq2Lr4"}, headers=auth_header(owner)
    )
    assert r.status_code in (200, 204), r.text
    db.expire_all()
    assert db.query(InboundMessage).filter_by(from_phone="972541112222").count() == 0


def test_admin_delete_takes_the_same_erase_and_syncs_resend(client, db, monkeypatch):
    """Both doors share delete_user_and_data (MEH-2585); the admin one too.
    Also: the newsletter address leaves Resend Contacts, and the 05… / +972…
    notations of her number are matched, not only Meta's 972…."""
    removed: list[str] = []
    monkeypatch.setattr(
        "app.services.newsletter_sync.sync_unsubscribe",
        lambda email: removed.append(email),
    )
    admin = make_user(db, email="admin3252@example.com", role="admin")
    victim = make_user(db, email="victim3252@example.com")
    victim.phone = "+972 52-765-4321"
    db.commit()
    producer = make_producer(db, name="Farm 3252")
    _trail(
        db, email="victim3252@example.com", phone_stored="0527654321", producer=producer
    )
    db.add(InboundMessage(from_phone="+972527654321", body="עוד הודעה"))
    db.commit()

    r = client.delete(f"/admin/users/{victim.id}", headers=auth_header(admin))
    assert r.status_code in (200, 204), r.text
    db.expire_all()
    assert (
        db.query(NewsletterSubscriber).filter_by(email="victim3252@example.com").count()
        == 0
    )
    assert (
        db.query(InboundMessage)
        .filter(InboundMessage.from_phone.in_(["0527654321", "+972527654321"]))
        .count()
        == 0
    )
    assert db.query(OutboundMessage).filter_by(to_phone="0527654321").count() == 0
    assert removed == ["victim3252@example.com"]


# --- An address nobody proved is not hers -----------------------------------
# Sign-up, sign-in and an email change all work before the address is verified,
# so an account can carry someone else's address. Deleting that account must
# not touch what the address's real owner gave us without an account.

PASSWORD = valid_user_register_payload()["password"]  # the one make_user sets


def _address_owner(db, monkeypatch, email):
    """Rows of a person who has no account; also records Resend removals."""
    removed: list[str] = []
    monkeypatch.setattr(
        "app.services.newsletter_sync.sync_unsubscribe",
        lambda address: removed.append(address),
    )
    producer = make_producer(db, name="Farm unverified")
    _trail(db, email=email, phone_stored="972528888888", producer=producer)
    db.add(
        EmailLog(
            kind="cart_reminder", outcome="sent", recipient_hash=address_hash(email)
        )
    )
    db.commit()
    return removed


def _assert_untouched(db, email, removed):
    db.expire_all()
    for model in (
        NewsletterSubscriber,
        NewsletterPastConsent,
        ContactMessage,
        DeliveryWaitlistEntry,
    ):
        assert db.query(model).filter_by(email=email).count() == 1, model.__name__
    lead = db.query(OutreachLead).filter_by(suggested_by_email=email).one()
    assert lead.suggested_by_name == "דנה"
    assert lead.suggester_wants_update is True
    # The address-only row; the ones of the deleted account carry its user_id.
    assert (
        db.query(EmailLog)
        .filter_by(recipient_hash=address_hash(email), kind="cart_reminder")
        .count()
        == 1
    )
    assert removed == []


def test_signup_on_a_strangers_address_then_delete_keeps_her_rows(
    client, db, monkeypatch
):
    # https, so the client sends back the Secure fingerprint cookie the token needs.
    client.base_url = "https://testserver"
    email = "stranger-signup@example.com"
    removed = _address_owner(db, monkeypatch, email)
    r = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "name": "בדיקה",
            "terms_accepted": True,
        },
    )
    assert r.status_code in (200, 201), r.text
    client.cookies.clear()
    r = client.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]

    r = client.post(
        "/auth/me/delete",
        json={"password": PASSWORD},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert r.status_code == 200, r.text
    assert db.query(User).filter_by(email=email).count() == 0
    _assert_untouched(db, email, removed)


def test_email_change_to_a_strangers_address_then_delete_keeps_her_rows(
    client, db, monkeypatch
):
    email = "stranger-change@example.com"
    removed = _address_owner(db, monkeypatch, email)
    user = make_user(db, email="mover@example.com")  # verified, at her own address
    r = client.patch(
        "/users/me",
        json={"email": email, "current_password": PASSWORD},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    client.cookies.clear()
    db.refresh(user)
    # Asked for and never proved: the wish is no proof either.
    assert (user.email, user.pending_email) == ("mover@example.com", email)

    token = create_access_token(user.id, user.token_version)
    r = client.post(
        "/auth/me/delete",
        json={"password": PASSWORD},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert r.status_code == 200, r.text
    assert db.query(User).filter_by(email=email).count() == 0
    # Her own, proved address leaves the mailing list; the stranger's stays.
    assert removed == ["mover@example.com"]
    _assert_untouched(db, email, [])


def test_admin_delete_of_an_unverified_account_keeps_the_strangers_rows(
    client, db, monkeypatch
):
    email = "stranger-admin@example.com"
    removed = _address_owner(db, monkeypatch, email)
    admin = make_user(db, email="admin-unverified@example.com", role="admin")
    fake = make_user(db, email=email, email_verified=False)

    r = client.delete(f"/admin/users/{fake.id}", headers=auth_header(admin))

    assert r.status_code in (200, 204), r.text
    _assert_untouched(db, email, removed)


def test_unverified_delete_still_erases_what_the_account_itself_made(client, db):
    """What is tied to the account, not only to the address, goes as before."""
    user = make_user(db, email="unproved@example.com", email_verified=False)
    user.phone = "0531234567"
    producer = make_producer(db, name="Farm own rows")
    db.add(
        DeliveryWaitlistEntry(
            producer_id=producer.id,
            city="חדרה",
            city_key="hadera",
            email="unproved@example.com",
            user_id=user.id,
        )
    )
    db.add(InboundMessage(from_phone="972531234567", body="היי"))
    db.add(
        EmailLog(
            kind="welcome",
            outcome="sent",
            recipient_hash=address_hash("unproved@example.com"),
            user_id=user.id,
        )
    )
    db.commit()

    r = client.post(
        "/auth/me/delete", json={"password": PASSWORD}, headers=auth_header(user)
    )

    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.query(DeliveryWaitlistEntry).count() == 0
    assert db.query(InboundMessage).count() == 0
    assert db.query(EmailLog).filter_by(kind="welcome").count() == 0


@pytest.mark.parametrize("verified", [True, False])
def test_an_open_staff_invitation_goes_with_a_proved_address(client, db, verified):
    """MEH-4467: it carries her email and no account, so nothing cascades. An
    address she never proved may be another person's: that invitation stays."""
    email = "Invited@example.com"
    user = make_user(db, email=email.lower(), email_verified=verified)
    other = make_producer(db, name="קייטרינג השדה")
    db.add(
        ProducerStaff(
            producer_id=other.id,
            invited_email=email,
            status="pending",
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        )
    )
    db.commit()
    res = client.post(
        "/auth/me/delete", json={"password": "Zx7Yp9Mq2Lr4"}, headers=auth_header(user)
    )
    assert res.status_code == 200, res.text
    db.expire_all()
    assert db.query(ProducerStaff).count() == (0 if verified else 1)
