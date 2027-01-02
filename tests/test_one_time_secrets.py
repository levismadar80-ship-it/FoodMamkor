"""One-time secrets are stored as hashes only (decision card, Sapir 03/12/2026).

Before: `phone_otp_tokens.code`, `user_phone_otp_tokens.code`,
`users.reset_token` and `users.email_verify_token` held the live secret, so a
read of the database (a backup, a read-only role) was enough to reset a
password or verify a phone. The business-phone code also had no cap on wrong
guesses. After: every one of them goes through services/one_time_secret, the
row holds a hash, and the secret exists only in the message that was sent.

The behaviour tests send the secret the way a person gets it (the mail or the
WhatsApp message, captured), then read the row and use the secret.
"""

from unittest.mock import patch

import pytest
from sqlalchemy import text

from app.auth import verify_password
from app.database import Base
from app.models import PhoneOtpToken, Producer, User, UserPhoneOtpToken
from app.routers import producer_me_review
from app.services import phone_code_send
from app.services import one_time_secret
from conftest import auth_header, make_producer, make_user

PHONE = "0501234567"


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(
        phone_code_send,
        "_send_whatsapp_otp",
        lambda phone, code, test_cause=False: calls.append((phone, code)) or True,
    )
    return calls


@pytest.fixture
def no_rate_limit(monkeypatch):
    from app.rate_limit import limiter

    monkeypatch.setattr(limiter, "enabled", False)


# ---------------------------------------------------------------------------
# Password reset and email verification links
# ---------------------------------------------------------------------------


def test_the_reset_link_works_and_the_row_holds_only_its_hash(client, db):
    user = make_user(db, email="reset1@example.com")
    with patch("app.routers.auth._send_reset_email") as send:
        client.post("/auth/forgot-password", json={"email": "reset1@example.com"})
    link = send.call_args.args[2]
    token = link.split("token=", 1)[1]

    db.refresh(user)
    assert user.reset_token != token
    assert user.reset_token == one_time_secret.token_hash(token)

    r = client.post(
        "/auth/reset-password",
        json={"token": token, "new_password": "Moshav-Bread-2026!"},
    )
    assert r.status_code == 200, r.text
    db.refresh(user)
    assert verify_password("Moshav-Bread-2026!", user.password_hash)


def test_the_stored_hash_itself_does_not_reset_the_password(client, db):
    """What a database reader holds is not a working link."""
    user = make_user(db, email="reset2@example.com")
    with patch("app.routers.auth._send_reset_email"):
        client.post("/auth/forgot-password", json={"email": "reset2@example.com"})
    db.refresh(user)
    r = client.post(
        "/auth/reset-password",
        json={"token": user.reset_token, "new_password": "Moshav-Bread-2026!"},
    )
    assert r.status_code == 404


def test_the_verify_link_from_register_works_and_is_not_stored(client, db):
    with patch("app.routers.auth._send_verify_email") as send:
        r = client.post(
            "/auth/register",
            json={
                "terms_accepted": True,
                "email": "verify1@example.com",
                "password": "Moshav-Bread-2026!",
                "name": "נועה כהן",
            },
        )
    assert r.status_code in (200, 201), r.text
    token = send.call_args.args[2]
    user = db.query(User).filter(User.email == "verify1@example.com").one()
    assert user.email_verify_token == one_time_secret.token_hash(token)

    r = client.post("/auth/verify-email", json={"token": user.email_verify_token})
    assert r.status_code == 404  # the hash is not a link
    r = client.post("/auth/verify-email", json={"token": token})
    assert r.status_code == 200, r.text
    db.refresh(user)
    assert user.email_verified is True


def test_a_link_stored_before_the_change_keeps_working(client, db):
    """The migration hashes the stored token in SQL; Postgres's sha256 must
    give the same value as token_hash, or every pending link breaks."""
    raw = "a-link-mailed-before-the-migration-0123456789"
    sql_hash = db.execute(
        text("SELECT encode(sha256(convert_to(:t, 'UTF8')), 'hex')"), {"t": raw}
    ).scalar()
    assert sql_hash == one_time_secret.token_hash(raw)


# ---------------------------------------------------------------------------
# Phone codes
# ---------------------------------------------------------------------------


def _owner_with_phone(db):
    # REUSES: tests/test_meh2231_otp_test_numbers.py::_producer_user
    producer = make_producer(db, name="חוות בדיקה")
    producer.phone = PHONE
    db.commit()
    owner = make_user(db, email="otp-owner@example.com", role="producer")
    owner.producer_id = producer.id
    db.commit()
    return owner, producer


def test_the_business_phone_code_is_stored_as_a_hash(client, db, sent):
    owner, producer = _owner_with_phone(db)
    r = client.post("/producers/me/verify-phone", headers=auth_header(owner))
    assert r.status_code == 200, r.text
    code = sent[-1][1]
    row = db.query(PhoneOtpToken).filter_by(producer_id=producer.id).one()
    assert row.code is None
    assert row.code_hash == one_time_secret.code_hash(PHONE, code)

    r = client.post(
        "/producers/me/verify-phone/confirm",
        json={"code": code},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(Producer, producer.id).phone_verified is True


def test_five_wrong_guesses_kill_the_business_phone_code(
    client, db, sent, no_rate_limit
):
    owner, producer = _owner_with_phone(db)
    client.post("/producers/me/verify-phone", headers=auth_header(owner))
    code = sent[-1][1]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        r = client.post(
            "/producers/me/verify-phone/confirm",
            json={"code": wrong},
            headers=auth_header(owner),
        )
        assert r.status_code == 400
    r = client.post(
        "/producers/me/verify-phone/confirm",
        json={"code": code},
        headers=auth_header(owner),
    )
    assert r.status_code == 400  # the right code is dead after five misses
    db.expire_all()
    assert db.get(Producer, producer.id).phone_verified is False


def test_the_user_phone_code_is_stored_as_a_hash(client, db, sent):
    user = make_user(db, email="otp-user@example.com")
    user.phone = PHONE
    db.commit()
    r = client.post("/users/me/verify-phone", headers=auth_header(user))
    assert r.status_code == 200, r.text
    code = sent[-1][1]
    row = db.query(UserPhoneOtpToken).filter_by(user_id=user.id).one()
    assert row.code is None
    assert row.code_hash == one_time_secret.code_hash(row.phone, code)
    r = client.post(
        "/users/me/verify-phone/confirm",
        json={"code": code},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text


def test_a_code_hash_is_bound_to_its_phone():
    assert one_time_secret.code_matches(
        one_time_secret.code_hash("972501234567", "123456"), "972501234567", "123456"
    )
    assert not one_time_secret.code_matches(
        one_time_secret.code_hash("972501234567", "123456"), "972509999999", "123456"
    )
    assert not one_time_secret.code_matches(None, "972501234567", "123456")


# ---------------------------------------------------------------------------
# The guard: every column that holds a one-time secret says how it is stored.
# ---------------------------------------------------------------------------

# Columns whose name says token or code. Each is either stored as a hash, or
# listed with the reason it has to stay readable. What this guard can and
# cannot see: it finds a column by its NAME, so a secret named `pin`, `secret`
# or `nonce` slips past it; and "hash" here is a label a person wrote, which
# nothing checks against the code that writes the column. The behaviour tests
# above are what prove the four columns of this card are hashed.
SECRET_COLUMNS = {
    # hashed through services/one_time_secret
    "users.reset_token": "hash",
    "users.email_verify_token": "hash",
    "users.pending_email_token": "hash",
    "phone_otp_tokens.code_hash": "hash",
    "user_phone_otp_tokens.code_hash": "hash",
    "product_order_phone_codes.code_hash": "hash",
    "producers.owner_invite_token_hash": "hash",
    "producers.owner_invite_code_hash": "hash",
    "producer_order_feeds.token_hash": "hash",  # MEH-3962 calendar link
    "order_handover_links.token_hash": "hash",  # MEH-4232 one list of orders
    # hashed by their own module (sha256 of a high-entropy random token, so a
    # dump gives nothing; not yet routed through one_time_secret)
    "producer_staff.token_hash": "hash",
    "share_links.code_hash": "hash",
    "admin_recovery_codes.code_hash": "hash",
    "product_orders.status_token_hash": "hash",
    "oauth_grants.code_hash": "hash",
    "oauth_grants.access_token_hash": "hash",
    "oauth_grants.refresh_token_hash": "hash",
    # NULL on every row since f2a8c4e6b9d1; waits for its drop revision
    "phone_otp_tokens.code": "retired",
    "user_phone_otp_tokens.code": "retired",
    # readable on purpose
    "registrations.cancel_token": "readable: rebuilt into the cancel link of "
    "every later reminder mail",
    "outreach_leads.prefill_token": "readable: the admin copies the prefill "
    "link from the lead row",
    "home_product_whatsapp_clicks.rating_token": "readable: retired feature, "
    "no writer; goes with the home_products drop",
    "favorite_share_links.token": "readable: the user copies the same link "
    "again later; it opens public business cards and names nobody (MEH-4783)",
    "group_buy_commits.pickup_code": "readable: shown to the buyer and the "
    "business at pickup",
    "product_orders.pickup_code": "readable: shown to the buyer and the business",
    "rescue_orders.pickup_code": "readable: shown to the buyer and the business",
    # not secrets
    "users.token_version": "not a secret: a counter",
    "oauth_grants.token_version": "not a secret: a counter",
    "oauth_grants.code_used_at": "not a secret: a timestamp",
    "oauth_grants.code_challenge": "not a secret: the PKCE challenge is a "
    "public hash of the client's verifier (RFC 7636 §4.2)",
    "outbound_messages.error_code": "not a secret: a provider error number",
    "producers.rejection_reason_code": "not a secret: a reason id",
    "home_products.zip_code": "not a secret: an address part",
    "kashrut_badge_requests.badge_code": "not a secret: a badge id",
    "product_tags.code": "not a secret: a diet tag id (MEH-4237)",
}

_SECRET_WORDS = ("token", "code", "otp")
_NOT_A_SECRET_SUFFIXES = ("_expires_at", "_attempts", "_sent_at")


def test_every_token_or_code_column_is_listed():
    found = {
        f"{table.name}.{column.name}"
        for table in Base.metadata.sorted_tables
        for column in table.columns
        if any(word in column.name for word in _SECRET_WORDS)
        and not column.name.endswith(_NOT_A_SECRET_SUFFIXES)
    }
    assert found == set(SECRET_COLUMNS), (
        "A column named like a token or code was added or removed. Store a "
        "one-time secret as a hash (services/one_time_secret) and list it "
        "here, or list it with the reason it has to stay readable.\n"
        f"new: {sorted(found - set(SECRET_COLUMNS))}\n"
        f"gone: {sorted(set(SECRET_COLUMNS) - found)}"
    )


def test_no_live_row_holds_a_plaintext_phone_code(client, db, sent):
    """After a real send through both flows, the retired column is empty."""
    owner, _producer = _owner_with_phone(db)
    client.post("/producers/me/verify-phone", headers=auth_header(owner))
    user = make_user(db, email="otp-user2@example.com")
    user.phone = "0527654321"
    db.commit()
    client.post("/users/me/verify-phone", headers=auth_header(user))
    assert len(sent) == 2
    assert db.query(PhoneOtpToken).filter(PhoneOtpToken.code.isnot(None)).count() == 0
    assert (
        db.query(UserPhoneOtpToken).filter(UserPhoneOtpToken.code.isnot(None)).count()
        == 0
    )
