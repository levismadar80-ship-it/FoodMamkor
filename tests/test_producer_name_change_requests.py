"""MEH-1872 — the re-moderated business-name edit path.

MEH-1851 removed `name` from the owner-writable set because a plain setattr
let an approved business become a different business after approval. The whole
point of this feature is that the public name does NOT move until an admin
says so, so that is what these tests assert — the behaviour, not the presence
of the new table (workflow.md §3.6: an exploit-proving test asserts behaviour,
otherwise an inert implementation passes by construction).
"""

import pytest

from app.services import content_notifications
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
        resp = client.get(
            "/admin/name-change-requests", headers=auth_header(consumer)
        )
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
