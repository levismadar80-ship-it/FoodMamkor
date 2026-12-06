"""MEH-4370: the /v/ preview code also claims an ownerless draft.

Sapir 06/12/2026: every outreach message carried two links, the preview (/v/)
and the claim (/c/), and minting a new /c/ code expires the earlier one. The
preview page now links to /c/<its own code>, so the claim flow accepts a live
short `draft_preview` code with every check a /c/ code gets.
"""

import pytest

from conftest import auth_header, make_producer, make_user
from app.models import Producer, User
from app.services import share_links

CLAIM = "/producer-claim"
PREVIEW = "/producer-claim/preview"


@pytest.fixture(autouse=True)
def _quiet_side_effects(monkeypatch):
    for name in (
        "notify_producer_registered",
        "score_producer",
        "notify_admin_draft_claimed",
        "send_welcome_email",
        "send_email",
    ):
        monkeypatch.setattr(f"app.routers.producer_claim.{name}", lambda *a, **k: None)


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


def _body(token):
    return {"token": token, "declaration_accepted": True, "terms_accepted": True}


def _owner_id(db, producer_id):
    db.expire_all()
    row = db.query(User.id).filter(User.producer_id == producer_id).first()
    return row.id if row else None


def test_a_preview_code_previews_and_claims_an_ownerless_draft(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    code = _preview_code(client, admin, p.id)

    r = client.post(PREVIEW, json={"token": code})
    assert r.status_code == 200, r.text
    assert r.json()["name"] == p.name

    owner = make_user(db, email="owner-4370@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(owner))
    assert r.status_code == 200, r.text
    assert _owner_id(db, p.id) == owner.id
    db.expire_all()
    # Claiming publishes nothing: the draft waits for her submit + approval.
    assert db.get(Producer, p.id).status == "draft"
    # A second account with the same code reads «כבר שויך».
    other = make_user(db, email="other-4370@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(other))
    assert r.status_code == 409, r.text


def test_claiming_by_preview_code_leaves_the_sent_claim_link_alone(client, db):
    # No /c/ code is minted or expired by the preview path, so a /c/ link
    # already sent keeps working until someone claims.
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    claim = _claim_code(client, admin, p.id)
    _preview_code(client, admin, p.id)
    assert client.post(PREVIEW, json={"token": claim}).status_code == 200


def test_an_unverified_account_cannot_claim_with_a_preview_code(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    code = _preview_code(client, admin, p.id)
    unverified = make_user(
        db, email="unverified-4370@example.com", email_verified=False
    )
    r = client.post(CLAIM, json=_body(code), headers=auth_header(unverified))
    assert r.status_code == 403, r.text
    assert _owner_id(db, p.id) is None


def test_an_expired_preview_code_does_not_claim(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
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
    p = make_producer(db, status="draft")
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
    p = make_producer(db, status="draft")
    code = _preview_code(client, admin, p.id)
    owner = make_user(db, email="first-4370@example.com")
    assert (
        client.post(CLAIM, json=_body(code), headers=auth_header(owner)).status_code
        == 200
    )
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


def test_new_link_request_with_a_preview_code_tells_nobody(client, db, monkeypatch):
    # Unchanged by MEH-4370: the «send me a new link» route reads claim codes
    # only, so a preview code notifies no admin.
    sent = []
    monkeypatch.setattr(
        "app.routers.producer_claim.notify_admin_claim_link_requested",
        lambda *a, **k: sent.append(a),
    )
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    code = _preview_code(client, admin, p.id)
    r = client.post("/producer-claim/new-link-request", json={"token": code})
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True}
    assert sent == []
