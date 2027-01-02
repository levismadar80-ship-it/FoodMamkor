"""MEH-4106: a /c/ claim needs a verified email, and an old /c/ link dies.

Before this:
- POST /producer-claim took get_current_user, so an account with an
  unverified (possibly mistyped) address could take the draft, and the claim
  notices and welcome email went to that address.
- A /c/ link was never revoked. A second mint left the first one working
  until its own expiry, and after a detach that left an ownerless draft an
  old link could hand the page to whoever still held it.
"""

import pytest

from conftest import auth_header, make_producer, make_user
from app.models import Producer, User

CLAIM = "/producer-claim"
PREVIEW = "/producer-claim/preview"


@pytest.fixture(autouse=True)
def _quiet_side_effects(monkeypatch):
    for name in (
        "notify_producer_registered",
        "score_producer",
        "notify_admin_draft_claimed",
        "send_welcome_email",
    ):
        monkeypatch.setattr(f"app.services.draft_claimed_sends.{name}", lambda *a, **k: None)


def _code(client, admin, producer_id):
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


def test_an_unverified_account_cannot_claim_and_the_link_survives(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    code = _code(client, admin, p.id)
    unverified = make_user(
        db, email="unverified-4106@example.com", email_verified=False
    )

    r = client.post(CLAIM, json=_body(code), headers=auth_header(unverified))
    assert r.status_code == 403, r.text
    assert r.json()["detail"]["code"] == "email_unverified"
    assert _owner_id(db, p.id) is None

    verified = make_user(db, email="verified-4106@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(verified))
    assert r.status_code == 200, r.text
    assert _owner_id(db, p.id) == verified.id


def test_a_new_link_kills_the_earlier_one(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    first = _code(client, admin, p.id)
    assert client.post(PREVIEW, json={"token": first}).status_code == 200
    second = _code(client, admin, p.id)

    assert client.post(PREVIEW, json={"token": first}).status_code == 404
    owner = make_user(db, email="owner-4106@example.com")
    r = client.post(CLAIM, json=_body(first), headers=auth_header(owner))
    assert r.status_code == 404, r.text
    assert _owner_id(db, p.id) is None

    assert client.post(PREVIEW, json={"token": second}).status_code == 200
    r = client.post(CLAIM, json=_body(second), headers=auth_header(owner))
    assert r.status_code == 200, r.text


def test_after_a_claim_and_a_detach_the_old_link_is_dead(client, db):
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    code = _code(client, admin, p.id)
    owner = make_user(db, email="first-owner-4106@example.com")
    assert (
        client.post(CLAIM, json=_body(code), headers=auth_header(owner)).status_code
        == 200
    )
    # The owner who opens her own link again still reads «כבר שויך».
    assert client.post(PREVIEW, json={"token": code}).status_code == 409

    r = client.post(
        f"/admin/producers/{p.id}/detach-owner",
        json={"confirm_name": p.name, "expected_owner_user_id": str(owner.id)},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(Producer, p.id).status == "draft"
    assert _owner_id(db, p.id) is None

    assert client.post(PREVIEW, json={"token": code}).status_code == 404
    stranger = make_user(db, email="stranger-4106@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(stranger))
    assert r.status_code == 404, r.text
    assert _owner_id(db, p.id) is None


def test_the_preview_link_survives_a_new_claim_link(client, db):
    # Only the claim scope is expired; the /v/ preview the owner was sent
    # keeps working.
    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    r = client.post(f"/admin/producers/{p.id}/preview-link", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    preview = r.json()["url"].rsplit("/", 1)[1]
    _code(client, admin, p.id)
    _code(client, admin, p.id)
    assert client.get(f"/producer-preview/{preview}").status_code == 200


def test_a_code_expired_while_the_claim_waited_on_the_lock_is_refused(
    client, db, monkeypatch
):
    # The claim reads the code, then waits on the producer row lock while a
    # re-mint expires it. Simulated by expiring the code right after the first
    # read: the read under the lock must see it dead.
    from app.routers import producer_claim
    from app.services import share_links

    admin = make_user(db, role="admin")
    p = make_producer(db, status="draft")
    code = _code(client, admin, p.id)
    real = producer_claim.link_producer_id
    calls = []

    def first_live_then_revoked(session, *a, **k):
        result = real(session, *a, **k)
        if not calls:
            share_links.revoke_share_codes(
                session, producer_id=p.id, scope="producer_claim"
            )
        calls.append(result)
        return result

    monkeypatch.setattr(producer_claim, "link_producer_id", first_live_then_revoked)
    owner = make_user(db, email="waiter-4106@example.com")
    r = client.post(CLAIM, json=_body(code), headers=auth_header(owner))
    assert calls[0] == p.id
    assert r.status_code == 404, r.text
    assert _owner_id(db, p.id) is None
