"""MEH-1872 — the re-moderated business-name edit path.

Since 30/12/2026 a name the AI approves is live at once (`TestLiveAtOnce`); the
tests above it run with no AI key, so every request in them waits.

MEH-1851 removed `name` from the owner-writable set because a plain setattr
let an approved business become a different business after approval. The whole
point of this feature is that the public name does NOT move until an admin
says so, so that is what these tests assert — the behaviour, not the presence
of the new table (workflow.md §3.6: an exploit-proving test asserts behaviour,
otherwise an inert implementation passes by construction).
"""

from datetime import timedelta

import pytest

from app import limits
from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import KashrutBadgeRequest, Producer
from app.services import admin_digest, approved_edit_moderation, content_notifications
from app.services.trust_tier import CERT_BADGE_CODES
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_producer, make_user


def _owner(db, producer):
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return user


def _admin(db):
    return make_user(db, role="admin")


class TestNameChangeRequest:
    def test_filing_a_request_does_not_move_the_public_name(self, client, db):
        """The invariant the feature exists for."""
        producer = make_producer(db, name="שם ישן")
        owner = _owner(db, producer)

        resp = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי", "reason": "שינוי מיתוג"},
            headers=auth_header(owner),
        )

        assert resp.status_code == 201, resp.text
        assert resp.json()["status"] == "pending"
        assert resp.json()["current_name"] == "שם ישן"

        db.refresh(producer)
        assert producer.name == "שם ישן"

        # And the public surface agrees — not just the row.
        public = client.get(f"/producers/{producer.id}")
        assert public.status_code == 200
        assert public.json()["name"] == "שם ישן"

    def test_approval_is_what_moves_the_name(self, client, db):
        producer = make_producer(db, name="שם ישן")
        owner = _owner(db, producer)
        admin = _admin(db)

        req_id = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי"},
            headers=auth_header(owner),
        ).json()["id"]

        resp = client.patch(
            f"/admin/name-change-requests/{req_id}",
            json={"status": "approved"},
            headers=auth_header(admin),
        )

        assert resp.status_code == 200, resp.text
        db.refresh(producer)
        assert producer.name == "שם חדש לגמרי"

    def test_rejection_leaves_the_name_alone(self, client, db):
        producer = make_producer(db, name="שם ישן")
        owner = _owner(db, producer)
        admin = _admin(db)

        req_id = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי"},
            headers=auth_header(owner),
        ).json()["id"]

        client.patch(
            f"/admin/name-change-requests/{req_id}",
            json={"status": "rejected", "reason_for_business": "לא מתאים"},
            headers=auth_header(admin),
        )

        db.refresh(producer)
        assert producer.name == "שם ישן"

    def test_a_decided_request_cannot_be_reviewed_twice(self, client, db):
        """Otherwise a second approval moves the public name from a decision
        that was already taken."""
        producer = make_producer(db, name="שם ישן")
        owner = _owner(db, producer)
        admin = _admin(db)

        req_id = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי"},
            headers=auth_header(owner),
        ).json()["id"]

        first = client.patch(
            f"/admin/name-change-requests/{req_id}",
            json={"status": "rejected"},
            headers=auth_header(admin),
        )
        assert first.status_code == 200

        second = client.patch(
            f"/admin/name-change-requests/{req_id}",
            json={"status": "approved"},
            headers=auth_header(admin),
        )
        assert second.status_code == 409
        db.refresh(producer)
        assert producer.name == "שם ישן"

    def test_only_one_pending_request_at_a_time(self, client, db):
        producer = make_producer(db, name="שם ישן")
        owner = _owner(db, producer)

        client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי"},
            headers=auth_header(owner),
        )
        second = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם אחר לגמרי"},
            headers=auth_header(owner),
        )

        assert second.status_code == 409

    def test_requesting_the_current_name_is_rejected(self, client, db):
        producer = make_producer(db, name="שם ישן")
        owner = _owner(db, producer)

        resp = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם ישן"},
            headers=auth_header(owner),
        )

        assert resp.status_code == 400


class TestNameChangeAuth:
    """Guard tests send schema-valid payloads — a 422 would prove nothing
    about the guard (regression rule 6)."""

    def test_anonymous_cannot_file(self, client, db):
        make_producer(db, name="שם ישן")
        resp = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי"},
        )
        assert resp.status_code in (401, 403)

    def test_a_consumer_cannot_file(self, client, db):
        consumer = make_user(db, role="consumer")
        resp = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי"},
            headers=auth_header(consumer),
        )
        assert resp.status_code == 403

    def test_an_owner_cannot_review_her_own_request(self, client, db):
        """The whole feature collapses if the requester is also the approver."""
        producer = make_producer(db, name="שם ישן")
        owner = _owner(db, producer)

        req_id = client.post(
            "/producers/me/name-change-requests",
            json={"requested_name": "שם חדש לגמרי"},
            headers=auth_header(owner),
        ).json()["id"]

        resp = client.patch(
            f"/admin/name-change-requests/{req_id}",
            json={"status": "approved"},
            headers=auth_header(owner),
        )

        assert resp.status_code == 403
        db.refresh(producer)
        assert producer.name == "שם ישן"

    def test_a_consumer_cannot_read_the_admin_queue(self, client, db):
        consumer = make_user(db, role="consumer")
        resp = client.get("/admin/name-change-requests", headers=auth_header(consumer))
        assert resp.status_code == 403


# --- MEH-4467: the owner hears the decision ---------------------------------


@pytest.fixture
def mails(monkeypatch):
    sent = []

    def _spy(to, subject, body, **kwargs):
        sent.append({"to": to, "subject": subject, "body": body, **kwargs})
        return True

    monkeypatch.setattr(content_notifications, "send_email", _spy)
    return sent


def _decide(client, db, producer, **decision):
    owner = _owner(db, producer)
    req_id = client.post(
        "/producers/me/name-change-requests",
        json={"requested_name": "מאפיית רותי"},
        headers=auth_header(owner),
    ).json()["id"]
    resp = client.patch(
        f"/admin/name-change-requests/{req_id}",
        json=decision,
        headers=auth_header(_admin(db)),
    )
    assert resp.status_code == 200, resp.text
    return owner, resp.json()


class TestTheOwnerHearsTheDecision:
    def test_approved_names_the_new_name_and_links_the_public_page(
        self, client, db, mails
    ):
        producer = make_producer(db, name="שם ישן")
        producer.status, producer.slug = "approved", "ruti-bakery"
        db.commit()
        owner, _ = _decide(client, db, producer, status="approved")
        [mail] = mails
        assert mail["to"] == owner.email
        assert mail["kind"] == "name_change_approved"
        assert mail["subject"] == "השם החדש של החנות אושר"
        assert "השם \"מאפיית רותי\" מופיע עכשיו בחנות שלכם: " in mail["body"]
        assert mail["body"].count("/p/ruti-bakery") == 1

    def test_approved_before_the_page_is_live_does_not_say_it_is_showing(
        self, client, db, mails
    ):
        producer = make_producer(db, name="שם ישן")
        producer.status = "draft"
        db.commit()
        _decide(client, db, producer, status="approved")
        [mail] = mails
        assert "מופיע עכשיו" not in mail["body"]
        assert "הוא עכשיו השם של החנות שלכם" in mail["body"]
        assert "/producer/dashboard" in mail["body"]

    def test_an_organizer_reads_page_and_not_shop(self, client, db, mails):
        producer = make_producer(db, name="שם ישן")
        producer.status, producer.slug = "approved", "ruti-market"
        producer.kind = "organizer"
        db.commit()
        _decide(client, db, producer, status="approved")
        assert mails[0]["subject"] == "השם החדש של העמוד אושר"
        assert "מופיע עכשיו בעמוד שלכם" in mails[0]["body"]

    def test_rejected_carries_the_reason_written_for_the_business(
        self, client, db, mails
    ):
        producer = make_producer(db, name="שם ישן")
        _, row = _decide(
            client,
            db,
            producer,
            status="rejected",
            reason_for_business="השם כבר שייך לעסק אחר",
        )
        [mail] = mails
        assert mail["kind"] == "name_change_rejected"
        assert mail["subject"] == "השם החדש לא אושר"
        assert "לא אישרנו את השם \"מאפיית רותי\", והשם הנוכחי נשאר." in mail["body"]
        assert "הסיבה: השם כבר שייך לעסק אחר" in mail["body"]
        assert row["admin_notes"] == "השם כבר שייך לעסק אחר"

    def test_a_team_note_is_neither_kept_nor_mailed(self, client, db, mails):
        """MEH-4856: the review route no longer takes `admin_notes`."""
        producer = make_producer(db, name="שם ישן")
        _, row = _decide(
            client, db, producer, status="rejected", admin_notes="הערה פנימית"
        )
        assert row["admin_notes"] is None
        [mail] = mails
        assert "הערה פנימית" not in mail["body"]
        assert "הסיבה" not in mail["body"]


def test_owner_never_reads_the_admin_note():
    """The reject window calls it an internal note, so the owner's shape drops it."""
    from app.schemas import schemas

    assert "admin_notes" not in schemas.ProducerNameChangeRequestOwnerOut.model_fields
    assert "admin_notes" in schemas.ProducerNameChangeRequestOut.model_fields


# ---------- MEH-1872, 30/12/2026: a name the AI approves is live at once ----------


@pytest.fixture
def ai(monkeypatch):
    """The AI's answer: APPROVED unless the test changes it. `asked` holds what
    it was given."""
    state = {"answer": "APPROVED", "asked": []}

    def moderate(texts, surface, system=None):
        state["asked"].append(texts)
        if callable(state["answer"]):
            return state["answer"]()
        return state["answer"]

    monkeypatch.setattr(approved_edit_moderation, "moderate", moderate)
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    return state


def _file(client, owner, name="לחם הכפר"):
    return client.post(
        "/producers/me/name-change-requests",
        json={"requested_name": name, "reason": "מיתוג"},
        headers=auth_header(owner),
    )


def _digest(db):
    rows = db.query(EmailOutbox).filter(EmailOutbox.kind == admin_digest.DIGEST_KIND)
    return [(row.subject, row.body) for row in rows]


class TestLiveAtOnce:
    def test_a_name_the_ai_approves_is_live_with_a_morning_line(self, client, db, ai):
        producer = make_producer(db, name="מאפיית הכפר")
        resp = _file(client, _owner(db, producer))

        assert resp.status_code == 201, resp.text
        assert resp.json()["status"] == "approved"
        assert client.get(f"/producers/{producer.id}").json()["name"] == "לחם הכפר"
        [(section, line)] = _digest(db)
        assert section == admin_digest.AUTO
        assert line == (
            "שם חדש: מאפיית הכפר נקראת עכשיו לחם הכפר. לשינוי: "
            f"{settings.frontend_url.rstrip('/')}/admin/producers/{producer.id}/edit"
        )
        # The reason is for the team; it could talk to the model.
        assert "מיתוג" not in str(ai["asked"])

    def test_after_a_live_change_another_can_be_made(self, client, db, ai):
        producer = make_producer(db, name="מאפיית הכפר")
        owner = _owner(db, producer)
        assert _file(client, owner).json()["status"] == "approved"
        second = _file(client, owner, "לחם הכפר והגליל")
        assert second.json()["current_name"] == "לחם הכפר"
        assert second.json()["status"] == "approved"

    @pytest.mark.parametrize("answer", ["FLAGGED", "REJECTED", None])
    def test_any_other_answer_waits(self, client, db, ai, answer):
        ai["answer"] = answer
        producer = make_producer(db, name="מאפיית הכפר")
        assert _file(client, _owner(db, producer)).json()["status"] == "pending"
        db.refresh(producer)
        assert producer.name == "מאפיית הכפר"
        assert _digest(db) == []

    @pytest.mark.parametrize(
        "row",
        [
            {"verified_at": utc_now},
            {"kashrut_verified_at": utc_now},
            {"status": "pending"},
            {"status": "inactive"},
        ],
        ids=["verified badge", "kashrut certificate", "not approved yet", "paused"],
    )
    def test_a_business_a_person_must_see_waits_and_costs_no_ai(
        self, client, db, ai, row
    ):
        producer = make_producer(db, name="מאפיית הכפר")
        for field, value in row.items():
            setattr(producer, field, value() if callable(value) else value)
        db.commit()
        assert _file(client, _owner(db, producer)).json()["status"] == "pending"
        db.refresh(producer)
        assert producer.name == "מאפיית הכפר"
        assert ai["asked"] == []

    def test_a_live_certificate_badge_waits(self, client, db, ai):
        producer = make_producer(db, name="מאפיית הכפר")
        code = next(iter(CERT_BADGE_CODES))
        db.add(
            KashrutBadgeRequest(
                producer_id=producer.id,
                badge_code=code,
                status="approved",
                expires_on=israel_today() + timedelta(days=30),
            )
        )
        db.commit()
        assert _file(client, _owner(db, producer)).json()["status"] == "pending"

    @pytest.mark.parametrize(
        "name",
        [
            "לחם  הגליל",
            "לחם הגליל חיפה",
            "לחמי הגליל",
            "הגליל",
            "לחם הכפר הכשר למהדרין",
        ],
        ids=["taken", "with a town", "a letter apart", "part of it", "says kosher"],
    )
    def test_a_name_that_is_not_only_hers_waits(self, client, db, ai, name):
        make_producer(db, name="לחם הגליל", status="pending")
        producer = make_producer(db, name="מאפיית הכפר")
        assert _file(client, _owner(db, producer), name).json()["status"] == "pending"

    def test_two_businesses_asking_for_one_name_at_once_only_one_gets_it(
        self, client, db, ai
    ):
        """The other one asks while the AI reads the first, and both are told
        yes: the second transaction waits for the first and then sees it."""
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        headers = [
            auth_header(_owner(db, make_producer(db, name=name)))
            for name in ("מאפיית א", "מתוק ב")
        ]
        together = Barrier(2)

        def both_read():
            together.wait(timeout=10)
            return "APPROVED"

        def ask(header):
            return client.post(
                "/producers/me/name-change-requests",
                json={"requested_name": "לחם הכפר"},
                headers=header,
            ).json()

        ai["answer"] = both_read
        with ThreadPoolExecutor(2) as pool:
            answers = list(pool.map(ask, headers))
        assert sorted(a["status"] for a in answers) == ["approved", "pending"]
        db.expire_all()
        assert db.query(Producer).filter_by(name="לחם הכפר").count() == 1

    def test_the_queue_says_who_has_the_name(self, client, db, ai):
        make_producer(db, name="לחם הכפר חיפה", status="pending")
        holder = make_producer(db, name="לחם הכפר")
        make_producer(db, name="גבינות העמק")
        producer = make_producer(db, name="מאפיית הכפר")
        _file(client, _owner(db, producer))
        [row] = client.get(
            "/admin/name-change-requests", headers=auth_header(_admin(db))
        ).json()
        assert [(t["name"], t["same"]) for t in row["taken_by"]] == [
            ("לחם הכפר", True),
            ("לחם הכפר חיפה", False),
        ]
        assert row["taken_by"][0]["id"] == str(holder.id)

    def test_a_badge_given_while_the_ai_was_reading_wins(self, client, db, ai):
        producer = make_producer(db, name="מאפיית הכפר")
        owner = _owner(db, producer)

        def badge_meanwhile():
            producer.verified_at = utc_now()
            db.commit()
            return "APPROVED"

        ai["answer"] = badge_meanwhile
        assert _file(client, owner).json()["status"] == "pending"

    def test_a_rename_by_the_admin_meanwhile_is_not_overwritten(self, client, db, ai):
        producer = make_producer(db, name="מאפיית הכפר")
        owner = _owner(db, producer)

        def renamed_meanwhile():
            producer.name = "מאפיית העמק"
            db.commit()
            return "APPROVED"

        ai["answer"] = renamed_meanwhile
        body = _file(client, owner).json()
        assert (body["status"], body["current_name"]) == ("pending", "מאפיית העמק")
        db.refresh(producer)
        assert producer.name == "מאפיית העמק"

    def test_the_live_name_is_cleaned_like_every_business_name(self, client, db, ai):
        producer = make_producer(db, name="מאפיית הכפר")
        resp = _file(client, _owner(db, producer), "<b>לחם</b>\nהכפר")
        assert resp.status_code == 201, resp.text
        db.refresh(producer)
        assert producer.name == "לחם הכפר"

    def test_changes_are_capped(self, client, db, ai, monkeypatch):
        monkeypatch.setitem(limits.CAPS, "name_changes", 1)
        producer = make_producer(db, name="מאפיית הכפר")
        owner = _owner(db, producer)
        assert _file(client, owner).status_code == 201
        assert _file(client, owner, "לחם הגליל").status_code == 409

    def test_a_test_business_changes_with_no_line(self, client, db, ai):
        producer = make_producer(db, name="מאפיית הכפר")
        producer.is_test = True
        db.commit()
        assert _file(client, _owner(db, producer)).json()["status"] == "approved"
        assert _digest(db) == []
