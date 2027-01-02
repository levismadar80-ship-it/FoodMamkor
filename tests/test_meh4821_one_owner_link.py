"""MEH-4821: the /c/ link of a draft opens the same page, with the same steps,
as the owner invite of an approved page (routes /auth/owner-invite/*).

Held here: what a /c/ link does on those routes, and every way it must not
work. The invite's own behaviour stays in test_producer_owner_invite.py and
test_meh3256_owner_invite_existing.py; the signed-in claim in
test_producer_claim.py.
"""

import threading
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.exc import OperationalError

from conftest import (
    SUBMIT_READY_IMAGE,
    auth_header,
    make_category,
    make_producer,
    make_user,
)
from app.auth import create_producer_claim_token
from app.constants import DECLARATION_VERSION, FARMER_DECLARATION_VERSION
from app.models import Producer, ProducerCategory, User
from app.routers import producer_claim
from app.services import share_links
from test_meh3256_owner_invite_existing import (
    ACCEPT_URL,
    CODE_URL,
    _accept,
    _arm,
    _consumer,
)
from test_producer_claim import (
    _claim_in_background,
    _wait_until_a_backend_queues_on_a_lock,
)
from test_producer_owner_invite import (
    INVITE_EMAIL,
    _row,
    accept_invite,
    approved,
    arm_code,
    invite,
    valid_accept_payload,
)

OPEN = "/auth/owner-invite/open"
ACCEPT = "/auth/owner-invite/accept"
EMAIL_CODE = "/auth/owner-invite/email-code"
NEW_LINK = "/producer-claim/new-link-request"


@pytest.fixture(autouse=True)
def sends(monkeypatch):
    """Record which messages each route queues, instead of sending them."""
    calls = []
    for path in (
        "services.draft_claimed_sends.notify_producer_registered",
        "services.draft_claimed_sends.score_producer",
        "services.draft_claimed_sends.notify_admin_draft_claimed",
        "services.draft_claimed_sends.send_welcome_email",
        "routers.producer_owner_invite.send_email",
        "routers.producer_owner_invite.notify_admin_owner_invite_accepted",
        "routers.producer_owner_invite.notify_admin_shop_connected",
        "routers.producer_owner_invite_existing.send_email",
        "routers.producer_owner_invite_existing.notify_admin_owner_invite_accepted",
        "routers.producer_owner_invite_existing.notify_admin_shop_connected",
        "routers.producer_claim.send_email",
        "routers.producer_claim.notify_admin_claim_link_requested",
    ):
        monkeypatch.setattr(
            f"app.{path}",
            lambda *a, _n=path.rsplit(".", 1)[1], **k: calls.append(_n),
        )
    monkeypatch.setattr(producer_claim, "_new_link_last_notice", {})
    return calls


DRAFT_SENDS = {
    "notify_producer_registered",
    "score_producer",
    "notify_admin_draft_claimed",
    "send_welcome_email",
}
LIVE_SENDS = {"send_email", "notify_admin_owner_invite_accepted"}


def _draft(db, **kw):
    kw.setdefault("images", [SUBMIT_READY_IMAGE])
    return make_producer(db, status="draft", **kw)


def _link(client, db, producer, kind="claim-link"):
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/producers/{producer.id}/{kind}", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    return r.json()["url"].rsplit("/", 1)[1]


def _publish_with_consent(db, producer):
    """What the admin's «פרסום בהסכמה» leaves while the /c/ link is out."""
    p = _row(db, producer)
    p.status = "approved"
    p.owner_invite_consent_note = "אישרה בוואטסאפ"
    db.commit()


def _owners(db, producer):
    db.expire_all()
    return db.query(User).filter(User.producer_id == producer.id).all()


def _assert_dead_everywhere(client, db, token):
    """404 on every route that takes the link, each with a valid body."""
    user = _consumer(db, email="dead-link-4821@example.com")
    signed = {
        "token": token,
        "code": "123456",
        "terms_accepted": True,
        "declaration_accepted": True,
    }
    answers = {
        OPEN: client.post(OPEN, json={"token": token}),
        EMAIL_CODE: client.post(
            EMAIL_CODE, json={"token": token, "email": INVITE_EMAIL}
        ),
        ACCEPT: client.post(ACCEPT, json=valid_accept_payload(token)),
        CODE_URL: client.post(
            CODE_URL, json={"token": token}, headers=auth_header(user)
        ),
        ACCEPT_URL: client.post(ACCEPT_URL, json=signed, headers=auth_header(user)),
    }
    assert {k: r.status_code for k, r in answers.items()} == dict.fromkeys(answers, 404)
    assert len({r.text for r in answers.values()}) == 1, "one answer for a dead link"


class TestOpen:
    def test_a_draft_opens_and_shows_no_address(self, client, db):
        p = _draft(db)
        token = _link(client, db, p)
        arm_code(client, token)  # an earlier visitor typed an address
        r = client.post(OPEN, json={"token": token})
        assert r.status_code == 200, r.text
        body = r.json()
        assert (body["state"], body["email"]) == ("draft", None)
        assert body["producer_name"] == p.name
        assert body["preview"]["is_live"] is False

    def test_an_invite_opens_with_its_address_and_state(self, client, db):
        for status, state in (("approved", "live"), ("inactive", "hidden")):
            p = approved(db, name=f"עסק {state}")
            p.status = status
            db.commit()
            r, token = invite(client, db, p, email=f"{state}-4821@example.com")
            assert r.status_code == 200, r.text
            body = client.post(OPEN, json={"token": token}).json()
            assert body["state"] == state
            assert body["email"] == f"{state}-4821@example.com"
            assert body["will_publish"] is (state == "hidden")

    def test_the_old_get_does_not_open_a_draft_link(self, client, db):
        """A /c/ code stays out of an API address (access logs)."""
        token = _link(client, db, _draft(db))
        assert client.get(f"/auth/owner-invite/{token}").status_code == 404


class TestAcceptDraft:
    def test_a_new_account_takes_the_draft_and_it_stays_a_draft(
        self, client, db, sends
    ):
        p = _draft(db)
        token = _link(client, db, p)
        r = accept_invite(client, token)
        assert r.status_code == 200, r.text

        (owner,) = _owners(db, p)
        assert (owner.email, owner.role, owner.email_verified) == (
            INVITE_EMAIL,
            "producer",
            True,
        )
        row = _row(db, p)
        assert row.status == "draft"
        assert row.declared_at is not None
        assert row.owner_invite_accepted_at is None
        assert row.claim_link_sent_at is None
        assert row.owner_invite_email is None and row.owner_invite_code_hash is None
        assert owner.name == p.name
        assert set(sends) == DRAFT_SENDS

    def test_a_signed_in_account_takes_the_draft(self, client, db, sends):
        p = _draft(db)
        token = _link(client, db, p)
        user = _consumer(db)
        r = _accept(client, token, user, _arm(client, token, user)[2])
        assert r.status_code == 200, r.text
        assert [u.id for u in _owners(db, p)] == [user.id]
        assert _row(db, p).status == "draft"
        assert _row(db, p).owner_invite_accepted_at is None
        assert set(sends) == DRAFT_SENDS

    def test_a_link_sent_before_the_share_codes_still_works(self, client, db):
        p = _draft(db)
        assert (
            accept_invite(client, create_producer_claim_token(p.id)[0]).status_code
            == 200
        )
        assert len(_owners(db, p)) == 1

    def test_the_link_works_once(self, client, db):
        p = _draft(db)
        token = _link(client, db, p)
        assert accept_invite(client, token).status_code == 200
        _assert_dead_everywhere(client, db, token)
        assert len(_owners(db, p)) == 1

    def test_a_wrong_code_gives_nothing(self, client, db, sends):
        p = _draft(db)
        token = _link(client, db, p)
        code = arm_code(client, token)
        wrong = "000000" if code != "000000" else "000001"
        r = client.post(ACCEPT, json=valid_accept_payload(token, wrong))
        assert r.status_code == 422, r.text
        assert _owners(db, p) == [] and sends == []
        # The right one still works after it.
        r = client.post(ACCEPT, json=valid_accept_payload(token, code))
        assert r.status_code == 200, r.text

    def test_a_signed_in_account_proves_its_address_first(self, client, db, sends):
        """The link and a session are not enough: no code, or a wrong one,
        hands over nothing."""
        p = _draft(db)
        token = _link(client, db, p)
        user = _consumer(db)
        code = _arm(client, token, user)[2]
        wrong = "000000" if code != "000000" else "000001"
        for proof in (None, wrong):
            r = _accept(client, token, user, proof)
            assert r.status_code == 422, r.text
            assert _owners(db, p) == [] and sends == []
            assert _row(db, p).claim_link_sent_at is not None
        # The right one still works after them.
        assert _accept(client, token, user, code).status_code == 200

    @pytest.mark.parametrize("ticked", [True, False])
    @pytest.mark.parametrize("account", ["new", "existing"])
    def test_the_posts_consent_is_kept_only_when_ticked(
        self, client, db, ticked, account
    ):
        p = _draft(db)
        token = _link(client, db, p)
        if account == "new":
            r = accept_invite(client, token, social_consent=ticked)
        else:
            user = _consumer(db)
            code = _arm(client, token, user)[2]
            r = _accept(client, token, user, code, social_consent=ticked)
        assert r.status_code == 200, r.text
        row = _row(db, p)
        assert (row.social_consent_at is not None) is ticked
        assert row.social_consent_source == ("claim" if ticked else None)


@pytest.mark.parametrize("signed_in", [False, True])
def test_a_grower_draft_records_both_declarations(client, db, signed_in):
    """MEH-3137: the grower line is required and kept on its own, and the
    licensing declaration beside it, whichever account takes the draft."""
    p = _draft(db)
    cat = make_category(db, name="ירקות")
    db.add(ProducerCategory(producer_id=p.id, category_id=cat.id))
    db.commit()
    token = _link(client, db, p)
    if signed_in:
        user = _consumer(db)
        code = _arm(client, token, user)[2]
        refused = _accept(client, token, user, code)
        assert refused.status_code == 422, refused.text
        r = _accept(client, token, user, code, farmer_declaration_accepted=True)
    else:
        assert accept_invite(client, token).status_code == 422
        r = accept_invite(client, token, farmer_declaration_accepted=True)
    assert r.status_code == 200, r.text
    row = _row(db, p)
    assert row.farmer_declared_at is not None
    assert row.farmer_declaration_version == FARMER_DECLARATION_VERSION
    assert row.declared_at is not None
    assert row.declaration_version == DECLARATION_VERSION


class TestPublishedMeanwhile:
    def test_a_page_published_with_consent_gets_the_live_messages(
        self, client, db, sends
    ):
        """She opened the link on a draft; the admin published it before she
        finished. The page is live, so «ממתין לאישור» would be false."""
        p = _draft(db)
        token = _link(client, db, p)
        code = arm_code(client, token)
        _publish_with_consent(db, p)
        r = client.post(ACCEPT, json=valid_accept_payload(token, code))
        assert r.status_code == 200, r.text
        # And what /claim sends for such a page: the admin hears of it and the
        # risk score runs. No welcome: «ממתין לאישור» would be false.
        assert set(sends) == LIVE_SENDS | {"notify_admin_draft_claimed", "score_producer"}
        row = _row(db, p)
        assert row.status == "approved" and row.owner_invite_accepted_at is not None


    def test_a_signed_in_owner_of_such_a_page_gets_the_same(self, client, db, sends):
        p = _draft(db)
        token = _link(client, db, p)
        user = _consumer(db)
        code = _arm(client, token, user)[2]
        _publish_with_consent(db, p)
        r = _accept(client, token, user, code)
        assert r.status_code == 200, r.text
        assert set(sends) == LIVE_SENDS | {"notify_admin_draft_claimed", "score_producer"}


    @pytest.mark.parametrize("linked_another_way", [False, True])
    def test_such_a_page_is_handed_over_once(self, client, db, linked_another_way):
        """Also when the owner was linked by a path that left
        `claim_link_sent_at` on the row: having an owner is enough."""
        p = _draft(db)
        token = _link(client, db, p)
        _publish_with_consent(db, p)
        if linked_another_way:
            _consumer(db, email="owner-4821@example.com").producer_id = p.id
            db.commit()
            assert _row(db, p).claim_link_sent_at is not None
        else:
            assert accept_invite(client, token).status_code == 200
        (owner,) = _owners(db, p)
        owner_id = owner.id
        _assert_dead_everywhere(client, db, token)
        assert [u.id for u in _owners(db, p)] == [owner_id]


def test_the_welcome_never_greets_her_by_the_business_name(client, db, monkeypatch):
    """An account opened from the link is named after the business; a signed-in
    one keeps the name she typed."""
    greeted = []
    monkeypatch.setattr(
        "app.services.draft_claimed_sends.send_welcome_email",
        lambda email, name, role, **k: greeted.append(name),
    )
    assert accept_invite(client, _link(client, db, _draft(db))).status_code == 200
    token = _link(client, db, _draft(db))
    user = _consumer(db)
    assert _accept(client, token, user, _arm(client, token, user)[2]).status_code == 200
    assert greeted == ["", user.name]


class TestDeadLinks:
    def test_a_re_mint_kills_the_link_and_the_code_it_asked_for(self, client, db):
        p = _draft(db)
        first = _link(client, db, p)
        code = arm_code(client, first)
        second = _link(client, db, p)
        _assert_dead_everywhere(client, db, first)
        r = client.post(ACCEPT, json=valid_accept_payload(second, code))
        assert r.status_code == 422, r.text
        assert _owners(db, p) == []

    @pytest.mark.parametrize("status", ["approved", "inactive", "rejected"])
    def test_a_page_that_left_the_draft_without_consent(self, client, db, status):
        p = _draft(db)
        token = _link(client, db, p)
        p.status = status
        db.commit()
        _assert_dead_everywhere(client, db, token)

    def test_a_preview_link_never_opens_here(self, client, db):
        """A /v/ code is passed around freely; it claims only with the code
        sent to the phone on the draft (MEH-4370)."""
        p = _draft(db)
        _assert_dead_everywhere(client, db, _link(client, db, p, "preview-link"))

    def test_a_link_revoked_after_it_was_read(self, client, db, monkeypatch):
        """The read under the row lock is the one that decides."""
        from app.services import owner_link

        p = _draft(db)
        token = _link(client, db, p)
        code = arm_code(client, token)
        real = owner_link.claim_link_page
        monkeypatch.setattr(
            owner_link,
            "claim_link_page",
            lambda session, t: (
                share_links.revoke_share_codes(
                    session, producer_id=p.id, scope="producer_claim"
                ),
                real(session, t),
            )[1],
        )
        r = client.post(ACCEPT, json=valid_accept_payload(token, code))
        assert r.status_code == 404, r.text
        assert _owners(db, p) == []
        assert db.query(User).filter(User.email == INVITE_EMAIL).first() is None


class TestRaces:
    def test_the_old_claim_waits_for_this_one_and_loses(self, client, db):
        """Both routes take the producer's row: a claim through the older page
        in flight behind an accept here finds an owner."""
        p = _draft(db)
        token = _link(client, db, p)
        first = make_user(db, email="first-4821@example.com")
        second = make_user(db, email="second-4821@example.com")
        second.last_active_at = datetime.now(timezone.utc).replace(tzinfo=None)
        db.commit()
        pid, first_id, headers = p.id, first.id, auth_header(second)

        from app.services.owner_link import claim_by_link

        assert claim_by_link(db, pid, token, datetime.now(timezone.utc), {})
        db.get(User, first_id).producer_id = pid
        db.flush()
        worker, out = _claim_in_background(client, token, headers)
        queued = _wait_until_a_backend_queues_on_a_lock()
        db.commit()
        worker.join(timeout=30)
        assert not worker.is_alive() and queued
        assert out["r"].status_code in (404, 409), out["r"].text
        assert [u.id for u in _owners(db, p)] == [first_id]


    def test_the_account_is_locked_before_the_page(self, client, db):
        """The order of claim_producer and detach_owner. While the account's
        row is held elsewhere, an accept waits for it and holds no lock on the
        page; the other way round, the two routes can deadlock."""
        p = _draft(db)
        token = _link(client, db, p)
        user = _consumer(db)
        # get_current_user's last-active write would wait for the row itself.
        user.last_active_at = datetime.now(timezone.utc).replace(tzinfo=None)
        db.commit()
        code = _arm(client, token, user)[2]
        pid, uid = p.id, user.id
        # Only what _accept reads, so the thread never touches this session.
        account = User(id=uid)
        db.query(User).filter(User.id == uid).with_for_update().one()
        out = {}

        def run():
            out["r"] = _accept(client, token, account, code)

        worker = threading.Thread(target=run)
        worker.start()
        queued = _wait_until_a_backend_queues_on_a_lock()
        try:
            db.query(Producer.id).filter(Producer.id == pid).with_for_update(
                nowait=True
            ).one()
            page_free = True
        except OperationalError:
            page_free = False
        db.rollback()
        worker.join(timeout=30)
        assert not worker.is_alive() and queued
        assert page_free, "the page was locked before the account"
        assert out["r"].status_code == 200, out["r"].text


class TestAnInviteReplacesTheDraftLink:
    def test_inviting_the_owner_ends_the_link_sent_before(self, client, db, sends):
        """The /c/ link went to a wrong number, the page was published, and the
        admin invites the right owner: the first holder is out at once."""
        p = _draft(db)
        old = _link(client, db, p)
        _publish_with_consent(db, p)
        assert client.post(OPEN, json={"token": old}).status_code == 200
        r, new = invite(client, db, p)
        assert r.status_code == 200, r.text
        _assert_dead_everywhere(client, db, old)
        assert _row(db, p).owner_invite_email == INVITE_EMAIL
        # The button on the dead link still reaches the admin.
        client.post(NEW_LINK, json={"token": old})
        assert sends.count("notify_admin_claim_link_requested") == 1
        assert accept_invite(client, new).status_code == 200

    def test_a_resend_never_mails_what_the_old_link_holder_typed(self, client, db):
        """An invite the site made by itself (access_request._send_link) keeps
        the /c/ link alive, so its holder can still write the address."""
        from app.routers.producer_owner_invite import _mint

        p = _draft(db)
        old = _link(client, db, p)
        _publish_with_consent(db, p)
        _mint(_row(db, p), None)
        db.commit()
        r = client.post(
            EMAIL_CODE, json={"token": old, "email": "stranger-4821@example.com"}
        )
        assert r.status_code == 200, r.text
        assert _row(db, p).owner_invite_email == "stranger-4821@example.com"

        admin = make_user(db, role="admin")
        r = client.post(
            f"/admin/producers/{p.id}/owner-invite/resend", headers=auth_header(admin)
        )
        assert r.status_code == 200, r.text
        assert r.json()["email"] is None
        assert _row(db, p).owner_invite_email is None
        _assert_dead_everywhere(client, db, old)


class TestNewLinkRequest:
    def test_the_old_link_of_a_page_hidden_after_consent_tells_the_admin(
        self, client, db, sends
    ):
        p = _draft(db)
        token = _link(client, db, p)
        _publish_with_consent(db, p)
        row = _row(db, p)
        row.status, row.claim_link_sent_at = "inactive", None
        db.commit()
        r = client.post(NEW_LINK, json={"token": token})
        assert r.status_code == 200 and r.json() == {"ok": True}
        assert sends == ["notify_admin_claim_link_requested"]
        assert client.post(OPEN, json={"token": token}).status_code == 404

    def test_a_lapsed_invite_tells_the_admin_once(self, client, db, sends):
        p = approved(db)
        _, token = invite(client, db, p)
        row = _row(db, p)
        row.owner_invite_expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        db.commit()
        for _ in range(2):
            r = client.post(NEW_LINK, json={"token": token})
            assert r.status_code == 200 and r.json() == {"ok": True}
        assert sends == ["notify_admin_claim_link_requested"]

    def test_a_cancelled_or_unknown_invite_answers_the_same_and_tells_nobody(
        self, client, db, sends
    ):
        p = approved(db)
        _, token = invite(client, db, p)
        admin = make_user(db, role="admin")
        r = client.delete(
            f"/admin/producers/{p.id}/owner-invite", headers=auth_header(admin)
        )
        assert r.status_code == 200, r.text
        for dead in (token, "x" * 43):
            r = client.post(NEW_LINK, json={"token": dead})
            assert r.status_code == 200 and r.json() == {"ok": True}
        assert sends == []


def test_a_draft_owner_never_sets_the_owner_of_another_page(client, db):
    """Control: the accept touches only the page behind the link."""
    p, other = _draft(db), _draft(db, name="עסק אחר")
    assert accept_invite(client, _link(client, db, p)).status_code == 200
    db.expire_all()
    assert db.get(Producer, other.id).declared_at is None
    assert _owners(db, other) == []
