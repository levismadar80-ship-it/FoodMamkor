"""MEH-4590 — a shop connects to its owner without the admin, on a TEST shop
only (Sapir's card, 31/12/2026: «רק בניסיון, על חנות בדיקה»).

The press on «לניהול החנות» sends a code to the saved phone or a link to the
saved email. A right code answers with the owner invite an admin would have
sent; its own page opens the account.
"""

from datetime import timedelta

import pytest

from app.config import settings
from app.database import SessionLocal
from app.models import Producer, User
from app.models.models import PhoneOtpToken
from app.routers import producer_me_review
from app.services import phone_code_send
from app.services.owner_invite_link import _hash_token
from app.services import access_request, auth_emails, auth_notifications
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

PHONE = "052-555-1234"
CODE = "246810"
WHO = {"name": "תמר כהן", "email": "tamar@example.com"}


@pytest.fixture
def mail(monkeypatch):
    """Every email of the flow: (kind, to, body). Nothing leaves."""
    sent = []

    def fake(to, subject, body, **kw):
        sent.append((kw.get("kind"), to, body))
        return "skipped_test" if kw.get("test_cause") else "sent"

    for module in (access_request, auth_emails):
        monkeypatch.setattr(module, "send_email_result", fake)
    monkeypatch.setattr(auth_notifications, "send_email", fake)
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    return sent


@pytest.fixture
def delivered(mail, monkeypatch):
    """As `mail`, but the mail leaves for a test shop too: what a real shop
    gets once the gate opens. Today send_email_result skips a test row."""

    def fake(to, subject, body, **kw):
        mail.append((kw.get("kind"), to, body))
        return "sent"

    monkeypatch.setattr(auth_emails, "send_email_result", fake)
    return mail


@pytest.fixture
def whatsapp(monkeypatch):
    sent = []
    monkeypatch.setattr(
        phone_code_send, "_send_whatsapp_otp", lambda *a, **k: sent.append(a)
    )
    return sent


@pytest.fixture
def fixed_code(monkeypatch):
    monkeypatch.setattr(
        phone_code_send,
        "_otp_test_code_for",
        lambda phone: CODE if phone == PHONE else None,
    )


def _shop(db, **fields):
    biz = make_producer(db, name="מאפיית הדגמה", status="approved")
    base = {"slug": "demo-bakery", "phone": PHONE, "is_test": True, "images": ["a.jpg"]}
    for key, value in (base | {"contact_email": None} | fields).items():
        setattr(biz, key, value)
    db.commit()
    return biz


@pytest.fixture
def admin(db):
    return auth_header(make_user(db, email="boss@example.com", role="admin"))


def _ask(client, biz, headers):
    return client.post(
        f"/producers/{biz.id}/ownership-request", json=WHO, headers=headers
    )


def _confirm(client, biz, headers, code=CODE):
    return client.post(
        f"/producers/{biz.id}/ownership-request/code",
        json={"name": "תמר כהן", "code": code},
        headers=headers,
    )


def _invite(db, biz):
    db.expire_all()
    return db.get(Producer, biz.id).owner_invite_token_hash


# --- nothing reaches a real business -----------------------------------------


@pytest.mark.parametrize("headers", ["visitor", "admin"])
def test_a_real_shop_gets_nothing_and_the_admin_is_asked(
    client, db, mail, whatsapp, fixed_code, admin, headers
):
    biz = _shop(db, is_test=False, contact_email="saved@example.com")
    r = _ask(client, biz, admin if headers == "admin" else {})
    assert r.json() == {"sent": True, "next": None}
    assert whatsapp == []
    assert [(kind, to) for kind, to, _ in mail] == [
        ("admin_shop_request", "admin@example.com")
    ]
    assert db.query(PhoneOtpToken).count() == 0
    assert _invite(db, biz) is None


def test_a_code_cannot_be_spent_on_a_real_shop(client, db, fixed_code, admin):
    biz = _shop(db)
    assert _ask(client, biz, admin).json()["next"] == "code"
    biz.is_test = False
    db.commit()
    assert _confirm(client, biz, {}).status_code == 422
    assert _invite(db, biz) is None


def test_a_test_shop_is_hidden_from_everyone_but_an_admin(client, db, mail, fixed_code):
    biz = _shop(db)
    other = auth_header(make_user(db, email="x@example.com"))
    for headers in ({}, other):
        assert _ask(client, biz, headers).status_code == 404
        assert _confirm(client, biz, headers).status_code == 404
    assert mail == []


# --- the phone ----------------------------------------------------------------


def test_the_right_code_answers_with_a_working_invite(
    client, db, mail, whatsapp, fixed_code, admin
):
    biz = _shop(db)
    page = client.get(f"/producers/{biz.id}", headers=admin).json()
    assert page["can_request_ownership"] is True
    assert _ask(client, biz, admin).json() == {"sent": True, "next": "code"}
    assert whatsapp == [] and mail == []
    r = _confirm(client, biz, admin)
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    token = r.json()["token"]
    assert _invite(db, biz) == _hash_token(token)
    row = db.get(Producer, biz.id)
    assert row.owner_invite_created_by is None and row.phone_verified is True
    assert row.owner_invite_name == "תמר כהן"
    assert client.get(f"/auth/owner-invite/{token}").status_code == 200
    # Proving the phone opens no account by itself.
    assert db.query(User).filter(User.producer_id == biz.id).count() == 0
    # The code is spent.
    assert _confirm(client, biz, admin).status_code == 422


def test_five_wrong_tries_kill_the_code(client, db, fixed_code, admin):
    biz = _shop(db)
    _ask(client, biz, admin)
    for _ in range(5):
        assert _confirm(client, biz, admin, "000000").status_code == 422
    assert _confirm(client, biz, admin).status_code == 422
    assert _invite(db, biz) is None


@pytest.mark.parametrize("change", ["expired", "phone", "owner"])
def test_a_code_is_dead_when(client, db, fixed_code, admin, change):
    biz = _shop(db)
    _ask(client, biz, admin)
    if change == "expired":
        db.query(PhoneOtpToken).update({"expires_at": utc_now() - timedelta(minutes=1)})
    elif change == "phone":
        biz.phone = "052-555-9876"
    else:
        make_user(db, email="own@example.com", role="producer").producer_id = biz.id
    db.commit()
    assert _confirm(client, biz, admin).status_code in (409, 422)
    assert _invite(db, biz) is None


def test_the_day_has_a_limit_and_then_a_person_is_asked(db, fixed_code):
    biz = _shop(db)
    for _ in range(access_request.HANDOVER_CODES_PER_DAY):
        assert access_request.start_handover(db, biz) == "code"
    assert access_request.start_handover(db, biz) is None


def test_a_test_shop_with_an_ordinary_phone_promises_no_code(db, whatsapp, fixed_code):
    assert access_request.start_handover(db, _shop(db, phone="052-555-7777")) is None
    assert whatsapp == []


# --- the email ----------------------------------------------------------------


def test_no_phone_sends_the_link_to_the_saved_email_only(
    client, db, delivered, fixed_code, admin
):
    biz = _shop(db, phone=None, contact_email="saved@example.com")
    assert _ask(client, biz, admin).json() == {"sent": True, "next": "link"}
    [(kind, to, body)] = delivered
    assert (kind, to) == ("owner_invite", "saved@example.com")
    assert "tamar" not in body and "תמר" not in body  # nothing the visitor typed
    token = body.split("/owner-invite/")[1].split()[0]
    assert _invite(db, biz) == _hash_token(token)


def test_a_link_that_was_skipped_is_not_promised(client, db, mail, fixed_code, admin):
    """Mail of a test row never leaves, so «we sent a link» would be false."""
    biz = _shop(db, phone=None, contact_email="saved@example.com")
    assert _ask(client, biz, admin).json() == {"sent": True, "next": None}
    assert mail[-1][:2] == ("admin_shop_request", "admin@example.com")
    assert _invite(db, biz) is None


def test_a_press_never_kills_a_link_that_is_out(
    client, db, delivered, fixed_code, admin
):
    biz = _shop(db, phone=None, contact_email="saved@example.com")
    _ask(client, biz, admin)
    before = _invite(db, biz)
    assert _ask(client, biz, admin).json() == {"sent": True, "next": None}
    assert _invite(db, biz) == before


def test_a_link_that_did_not_leave_is_not_kept(db, monkeypatch, fixed_code):
    biz = _shop(db, phone=None, contact_email="saved@example.com")
    monkeypatch.setattr(
        access_request, "send_ownership_link_email", lambda *a, **k: "failed"
    )
    assert access_request.start_handover(db, biz) is None
    assert _invite(db, biz) is None


# --- the row as it is under the lock ------------------------------------------


def _meanwhile(biz_id, **fields):
    """Another request commits after ours has read the shop."""
    with SessionLocal() as other:
        for key, value in fields.items():
            setattr(other.get(Producer, biz_id), key, value)
        other.commit()


def test_a_link_minted_meanwhile_stays(db, delivered, fixed_code):
    biz = _shop(db, phone=None, contact_email="saved@example.com")
    assert biz.owner_invite_token_hash is None  # read before the lock
    _meanwhile(
        biz.id,
        owner_invite_token_hash="first",
        owner_invite_expires_at=utc_now() + timedelta(days=1),
    )
    assert access_request.start_handover(db, biz) is None
    assert _invite(db, biz) == "first"


def test_a_shop_that_turned_real_meanwhile_gets_nothing(db, delivered, fixed_code):
    biz = _shop(db)
    assert access_request.start_handover(db, biz) == "code"
    assert biz.is_test
    _meanwhile(biz.id, is_test=False)
    assert access_request.finish_handover(db, biz, CODE, "תמר") is None
    db.rollback()
    db.refresh(biz)
    biz.is_test = True
    db.commit()
    assert biz.is_test
    _meanwhile(biz.id, is_test=False)
    assert access_request.start_handover(db, biz) is None
    assert delivered == [] and _invite(db, biz) is None


@pytest.mark.parametrize("way", ["code", "link"])
def test_no_consent_is_recorded_for_her(db, delivered, fixed_code, way):
    """The note is her recorded consent; it would revive an old /c/ link."""
    contact = {"phone": None, "contact_email": "saved@example.com"}
    biz = _shop(db, **(contact if way == "link" else {}))
    assert access_request.start_handover(db, biz) == way
    if way == "code":
        assert access_request.finish_handover(db, biz, CODE, "תמר")
    assert _invite(db, biz)
    assert db.get(Producer, biz.id).owner_invite_consent_note is None


# --- a person decides ---------------------------------------------------------


@pytest.mark.parametrize(
    "fields",
    [
        {"phone": "04-8123456"},
        {"phone": None},
        {"images": []},
        {"owner_invite_accepted_at": utc_now},
    ],
    ids=["landline", "no contact", "no photo", "handed over before"],
)
def test_goes_to_a_person_when(db, fixed_code, fields):
    fields = {k: v() if callable(v) else v for k, v in fields.items()}
    assert access_request.start_handover(db, _shop(db, **fields)) is None


@pytest.mark.parametrize("field", ["phone", "secondary_phone"])
def test_a_phone_of_two_businesses_goes_to_a_person(db, fixed_code, field):
    twin = make_producer(db, name="אחר", status="draft")
    setattr(twin, field, "+972525551234")
    db.commit()
    assert access_request.start_handover(db, _shop(db)) is None


def test_an_email_of_two_businesses_goes_to_a_person(db, mail, fixed_code):
    make_producer(db, name="אחר", status="draft").contact_email = "Saved@example.com"
    biz = _shop(db, phone=None, contact_email="saved@example.com")
    assert access_request.start_handover(db, biz) is None
    assert mail == []


# --- the admin hears about it ---------------------------------------------------


def test_the_admin_is_told_with_the_way_to_undo(mail):
    auth_notifications.notify_admin_shop_connected("מאפייה", "own@example.com")
    [(kind, to, body)] = mail
    assert (kind, to) == ("admin_shop_connected", "admin@example.com")
    assert "own@example.com" in body and "ניתוק בעלים" in body


@pytest.mark.parametrize("by_admin", [True, False])
def test_accepting_tells_the_admin_only_when_no_admin_sent_it(
    client, db, monkeypatch, fixed_code, by_admin
):
    """The whole way: code, invite, email code, account, and then the notice."""
    from app.routers import producer_owner_invite as invite

    told, codes = [], []
    monkeypatch.setattr(
        invite, "notify_admin_shop_connected", lambda *a, **k: told.append(a)
    )
    monkeypatch.setattr(
        invite, "send_owner_invite_code_email", lambda *a, **k: codes.append(a[2])
    )
    boss = make_user(db, email="boss@example.com", role="admin")
    biz = _shop(db)
    _ask(client, biz, auth_header(boss))
    token = _confirm(client, biz, auth_header(boss)).json()["token"]
    if by_admin:
        biz.owner_invite_created_by = boss.id
        db.commit()
    client.post(
        "/auth/owner-invite/email-code",
        json={"token": token, "email": "own@example.com"},
    )
    r = client.post(
        "/auth/owner-invite/accept",
        json={
            "token": token,
            "email": "own@example.com",
            "code": codes[0],
            "password": "Orchard-Lantern-8471",
            "terms_accepted": True,
            "declaration_accepted": True,
        },
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    owner = db.query(User).filter(User.producer_id == biz.id).one()
    assert (owner.email, owner.name) == ("own@example.com", "תמר כהן")
    assert [a[1] for a in told] == ([] if by_admin else ["own@example.com"])
