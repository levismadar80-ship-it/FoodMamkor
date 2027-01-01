"""MEH-4370: the /v/ preview code also claims an ownerless draft.

Sapir 06/12/2026: every outreach message carried two links, the preview (/v/)
and the claim (/c/), and minting a new /c/ code expires the earlier one. The
preview page now links to /c/<its own code>, so the claim flow accepts a live
short `draft_preview` code with every check a /c/ code gets.

Sapir 06/12/2026, second card («כמו גוגל ו-Yelp»): a preview code claims only
after a WhatsApp code to the phone already on the draft, so a forwarded /v/
link is not enough. A /c/ code claims as before.
"""

import threading
from datetime import datetime, timedelta, timezone

import pytest

from conftest import auth_header, make_producer, make_user
from app.database import SessionLocal
from app.models import Producer, User
from app.models.models import PhoneOtpToken
from app.models.share_links import ShareLink
from app.services import share_links
from app.utils.clock import utc_now

CLAIM = "/producer-claim"
PREVIEW = "/producer-claim/preview"
PHONE_CODE = "/producer-claim/phone-code"
CODE = "246810"
PHONE = "0521234567"


@pytest.fixture(autouse=True)
def _quiet_side_effects(monkeypatch):
    for name in (
        "services.draft_claimed_sends.notify_producer_registered",
        "services.draft_claimed_sends.score_producer",
        "services.draft_claimed_sends.notify_admin_draft_claimed",
        "services.draft_claimed_sends.send_welcome_email",
        "routers.producer_claim.send_email",
    ):
        monkeypatch.setattr(f"app.{name}", lambda *a, **k: None)
    # Every draft phone here takes the fixed-code path (MEH-2231's test
    # numbers), so no WhatsApp is sent and the code is known.
    monkeypatch.setattr(
        "app.routers.producer_me_review._otp_test_code_for", lambda phone: CODE
    )


def _draft(db, phone=PHONE):
    p = make_producer(db, status="draft")
    p.phone = phone
    db.commit()
    return p


def _preview_code(client, admin, producer_id):
    r = client.post(
        f"/admin/producers/{producer_id}/preview-link", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    return r.json()["url"].rsplit("/", 1)[1]


def _claim_code(client, admin, producer_id):
    r = client.post(
        f"/admin/producers/{producer_id}/claim-link", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    return r.json()["url"].rsplit("/", 1)[1]


def _body(token, phone_code=None):
    body = {"token": token, "declaration_accepted": True, "terms_accepted": True}
    if phone_code is not None:
        body["phone_code"] = phone_code
    return body


def _claim_with_phone(client, user, code):
    r = client.post(PHONE_CODE, json={"token": code}, headers=auth_header(user))
    assert r.status_code == 200, r.text
    return client.post(CLAIM, json=_body(code, CODE), headers=auth_header(user))


def _owner_id(db, producer_id):
    db.expire_all()
    row = db.query(User.id).filter(User.producer_id == producer_id).first()
    return row.id if row else None


def test_a_preview_code_previews_and_claims_an_ownerless_draft(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)

    r = client.post(PREVIEW, json={"token": code})
    assert r.status_code == 200, r.text
    assert r.json()["name"] == p.name
    assert r.json()["phone_code_required"] is True
    assert r.json()["phone_hint"] == "567"

    owner = make_user(db, email="owner-4370@example.com")
    r = _claim_with_phone(client, owner, code)
    assert r.status_code == 200, r.text
    assert _owner_id(db, p.id) == owner.id
    db.expire_all()
    # Claiming publishes nothing: the draft waits for her submit + approval.
    assert db.get(Producer, p.id).status == "draft"
    # The code proved the phone, so the dashboard does not ask again.
    assert db.get(Producer, p.id).phone_verified is True
    # Nor does her next order: the account that typed the code holds the number.
    assert db.get(User, owner.id).phone_verified is True
    assert db.get(User, owner.id).phone == PHONE
    # A second account with the same code reads «כבר שויך».
    other = make_user(db, email="other-4370@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(other))
    assert r.status_code == 409, r.text


def test_claiming_by_preview_code_leaves_the_sent_claim_link_alone(client, db):
    # No /c/ code is minted or expired by the preview path, so a /c/ link
    # already sent keeps working until someone claims.
    admin = make_user(db, role="admin")
    p = _draft(db)
    claim = _claim_code(client, admin, p.id)
    _preview_code(client, admin, p.id)
    r = client.post(PREVIEW, json={"token": claim})
    assert r.status_code == 200
    # A /c/ link asks for no WhatsApp code: the admin chose who got it.
    assert r.json()["phone_code_required"] is False
    assert r.json()["phone_hint"] is None


def test_an_unverified_account_cannot_claim_with_a_preview_code(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    unverified = make_user(
        db, email="unverified-4370@example.com", email_verified=False
    )
    r = client.post(CLAIM, json=_body(code), headers=auth_header(unverified))
    assert r.status_code == 403, r.text
    assert _owner_id(db, p.id) is None


def test_an_expired_preview_code_does_not_claim(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    share_links.revoke_share_codes(db, producer_id=p.id, scope="draft_preview")
    db.commit()

    assert client.post(PREVIEW, json={"token": code}).status_code == 404
    owner = make_user(db, email="late-4370@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(owner))
    assert r.status_code == 404, r.text
    assert _owner_id(db, p.id) is None


def test_a_preview_code_does_not_claim_a_live_page(client, db):
    # The consent-published exception (MEH-3945) is bound to the /c/ link the
    # admin sent; a preview code never reaches it.
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    _claim_code(client, admin, p.id)  # stamps claim_link_sent_at
    db.expire_all()
    row = db.get(Producer, p.id)
    row.status = "approved"
    row.owner_invite_consent_note = "אישרה בוואטסאפ 06/12"
    db.commit()

    assert client.post(PREVIEW, json={"token": code}).status_code == 409
    owner = make_user(db, email="live-4370@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(owner))
    assert r.status_code == 409, r.text
    assert _owner_id(db, p.id) is None


def test_a_detach_kills_the_preview_code(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="first-4370@example.com")
    assert _claim_with_phone(client, owner, code).status_code == 200
    r = client.post(
        f"/admin/producers/{p.id}/detach-owner",
        json={"confirm_name": p.name, "expected_owner_user_id": str(owner.id)},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(Producer, p.id).status == "draft"

    stranger = make_user(db, email="stranger-4370@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(stranger))
    assert r.status_code == 404, r.text
    assert _owner_id(db, p.id) is None


@pytest.mark.parametrize("token", ["Q" * 12, "aaa.bbb.ccc"])
def test_an_unknown_code_or_a_jwt_shape_gets_the_same_404(client, db, token):
    owner = make_user(db, email="guess-4370@example.com")
    r = client.post(CLAIM, json=_body(token), headers=auth_header(owner))
    assert r.status_code == 404, r.text
    assert client.post(PREVIEW, json={"token": token}).status_code == 404


@pytest.mark.parametrize(
    "days_ago, claimed, told", [(1, False, 1), (400, False, 0), (1, True, 0)]
)
def test_new_link_request_from_a_lapsed_preview_tells_the_admin(  # noqa: PLR0913
    client, db, monkeypatch, days_ago, claimed, told
):
    """MEH-4467: this test used to expect that nobody is told, while the page
    answers «קישור חדש בדרך למייל». Not for a page that has an owner, nor for a
    link that lapsed long ago."""
    sent = []
    monkeypatch.setattr(
        "app.routers.producer_claim.notify_admin_claim_link_requested",
        lambda *a, **k: sent.append(a),
    )
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    db.query(ShareLink).update({"expires_at": utc_now() - timedelta(days=days_ago)})
    if claimed:
        make_user(db, email="has-4467@example.com").producer_id = p.id
    db.commit()
    r = client.post("/producer-claim/new-link-request", json={"token": code})
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True}
    assert len(sent) == told


# --- The WhatsApp code (Sapir 06/12/2026, «כן, קוד בחיבור») -----------------


def test_a_preview_code_without_the_whatsapp_code_does_not_claim(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="nocode-4370@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(owner))
    assert r.status_code == 422, r.text
    assert _owner_id(db, p.id) is None


def test_a_wrong_whatsapp_code_does_not_claim_and_five_burn_the_code(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="wrong-4370@example.com")
    assert (
        client.post(
            PHONE_CODE, json={"token": code}, headers=auth_header(owner)
        ).status_code
        == 200
    )
    for _ in range(5):
        r = client.post(CLAIM, json=_body(code, "111111"), headers=auth_header(owner))
        assert r.status_code == 422, r.text
    # After five wrong tries the right code is dead too: guessing 10^6 codes
    # five at a time needs a new send each time, and sends are rate limited.
    r = client.post(CLAIM, json=_body(code, CODE), headers=auth_header(owner))
    assert r.status_code == 422, r.text
    assert _owner_id(db, p.id) is None


def test_a_code_sent_before_the_phone_changed_does_not_claim(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="moved-4370@example.com")
    client.post(PHONE_CODE, json={"token": code}, headers=auth_header(owner))
    db.expire_all()
    db.get(Producer, p.id).phone = "0539876543"
    db.commit()
    r = client.post(CLAIM, json=_body(code, CODE), headers=auth_header(owner))
    assert r.status_code == 422, r.text
    assert _owner_id(db, p.id) is None


def test_a_draft_with_no_phone_gets_no_code(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db, phone=None)
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="nophone-4370@example.com")
    r = client.post(PHONE_CODE, json={"token": code}, headers=auth_header(owner))
    assert r.status_code == 422, r.text
    assert client.post(PREVIEW, json={"token": code}).json()["phone_hint"] is None


def test_the_phone_code_route_refuses_a_claim_link_and_a_bad_code(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    claim = _claim_code(client, admin, p.id)
    owner = make_user(db, email="route-4370@example.com")
    r = client.post(PHONE_CODE, json={"token": claim}, headers=auth_header(owner))
    assert r.status_code == 409, r.text
    r = client.post(PHONE_CODE, json={"token": "Q" * 12}, headers=auth_header(owner))
    assert r.status_code == 404, r.text


def test_the_phone_code_route_needs_a_verified_account(client, db):
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    assert client.post(PHONE_CODE, json={"token": code}).status_code == 401
    unverified = make_user(db, email="unv2-4370@example.com", email_verified=False)
    r = client.post(PHONE_CODE, json={"token": code}, headers=auth_header(unverified))
    assert r.status_code == 403, r.text


def test_five_codes_a_day_per_draft_across_accounts(client, db, monkeypatch):
    # The route's limiter is per IP; the draft's own cap holds across accounts.
    monkeypatch.setattr("app.routers.producer_claim.CODES_PER_DAY", 2)
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    a = make_user(db, email="cap-a-4370@example.com")
    b = make_user(db, email="cap-b-4370@example.com")
    for user in (a, b):
        r = client.post(PHONE_CODE, json={"token": code}, headers=auth_header(user))
        assert r.status_code == 200, r.text
    r = client.post(PHONE_CODE, json={"token": code}, headers=auth_header(a))
    # 409, not 429: the page's own state, and errorMessage shows a 409's words.
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["code"] == "claim_phone_code_daily_cap"


def test_the_daily_cap_counts_codes_sent_at_the_same_moment(client, db, monkeypatch):
    """The request waits for one that holds the business, then counts its code."""
    monkeypatch.setattr("app.routers.producer_claim.CODES_PER_DAY", 1)
    p = _draft(db)
    code = _preview_code(client, make_user(db, role="admin"), p.id)
    headers = auth_header(make_user(db, email="same-4370@example.com"))
    producer_id, phone = p.id, p.phone
    db.commit()
    answers = []
    first = SessionLocal()
    try:
        first.query(Producer).filter(Producer.id == producer_id).with_for_update().one()
        second = threading.Thread(
            target=lambda: answers.append(
                client.post(PHONE_CODE, json={"token": code}, headers=headers)
            )
        )
        second.start()
        second.join(timeout=1)
        assert not answers, "it did not wait for the row"
        first.add(
            PhoneOtpToken(
                producer_id=producer_id,
                phone=phone,
                code_hash="x" * 64,
                expires_at=utc_now() + timedelta(minutes=10),
            )
        )
        first.commit()
    finally:
        first.close()
    second.join(timeout=20)
    assert answers[0].status_code == 409, answers[0].text


def test_a_second_send_kills_the_first_code(client, db, monkeypatch):
    codes = iter(["111111", "222222"])
    monkeypatch.setattr(
        "app.routers.producer_me_review._otp_test_code_for", lambda phone: next(codes)
    )
    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="resend-4370@example.com")
    for _ in range(2):
        client.post(PHONE_CODE, json={"token": code}, headers=auth_header(owner))
    r = client.post(CLAIM, json=_body(code, "111111"), headers=auth_header(owner))
    assert r.status_code == 422, r.text
    r = client.post(CLAIM, json=_body(code, "222222"), headers=auth_header(owner))
    assert r.status_code == 200, r.text


def test_an_expired_code_does_not_claim(client, db):
    from datetime import datetime, timedelta, timezone

    from app.models.models import PhoneOtpToken
    from app.utils.clock import utc_now

    admin = make_user(db, role="admin")
    p = _draft(db)
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="expired-4370@example.com")
    client.post(PHONE_CODE, json={"token": code}, headers=auth_header(owner))
    db.query(PhoneOtpToken).filter(PhoneOtpToken.producer_id == p.id).update(
        {"expires_at": utc_now() - timedelta(seconds=1)}
    )
    db.commit()
    r = client.post(CLAIM, json=_body(code, CODE), headers=auth_header(owner))
    assert r.status_code == 422, r.text
    assert _owner_id(db, p.id) is None


@pytest.mark.parametrize("verified", [True, False])
def test_an_account_that_proved_the_number_claims_without_a_code(client, db, verified):
    """MEH-4467 (Sapir 30/12/2026): the number she verified with an order is
    the draft's number, so the page is hers without a second code."""
    code = _preview_code(client, make_user(db, role="admin"), _draft(db).id)
    owner = make_user(db, email="proved-4370@example.com")
    owner.phone = PHONE
    owner.phone_verified_at = datetime.now(timezone.utc) if verified else None
    db.commit()

    seen = client.post(PREVIEW, json={"token": code}, headers=auth_header(owner)).json()
    assert seen["phone_code_required"] is not verified
    assert (seen["phone_hint"] is None) is verified
    # A visitor with no account learns nothing from it.
    assert client.post(PREVIEW, json={"token": code}).json()["phone_code_required"]

    r = client.post(CLAIM, json=_body(code), headers=auth_header(owner))
    assert r.status_code == (200 if verified else 422), r.text
    db.expire_all()
    claimed = db.get(User, owner.id).producer_id
    assert (claimed is not None) is verified
    if verified:
        assert db.get(Producer, claimed).phone_verified is True
