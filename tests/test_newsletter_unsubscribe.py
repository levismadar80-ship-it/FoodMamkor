"""MEH-1330 — newsletter one-click unsubscribe endpoint.

Covers the three states the acceptance criteria name: happy-path (valid
token removes the row), idempotent (clicking twice stays calm), and
bad-token (gentle 400, no stack trace). The token is stateless (signed
JWT, no DB column) so these exercise the real create/decode round-trip.
"""

from datetime import datetime, timedelta, timezone

import pytest

from app.models import NewsletterPastConsent, NewsletterSubscriber
from app.services.unsubscribe_links import create_unsubscribe_token
from app.api_errors import detail_text
from app.services.holiday_campaigns import ONE_CLICK_PATH
from app.services.retention_purge import run_purge


def _add_subscriber(db, email="reader@example.com"):
    sub = NewsletterSubscriber(email=email)
    db.add(sub)
    db.commit()
    return email


def _count(db, email):
    return (
        db.query(NewsletterSubscriber)
        .filter(NewsletterSubscriber.email == email)
        .count()
    )


class TestNewsletterUnsubscribe:
    def test_valid_token_removes_the_subscriber(self, client, db):
        email = _add_subscriber(db)
        assert _count(db, email) == 1
        token = create_unsubscribe_token(email)

        resp = client.post("/newsletter/unsubscribe", json={"token": token})

        assert resp.status_code == 200, resp.text
        assert _count(db, email) == 0

    def test_idempotent_second_click_stays_calm(self, client, db):
        email = _add_subscriber(db)
        token = create_unsubscribe_token(email)

        first = client.post("/newsletter/unsubscribe", json={"token": token})
        second = client.post("/newsletter/unsubscribe", json={"token": token})

        assert first.status_code == 200, first.text
        # Row already gone — still a calm 200, no error.
        assert second.status_code == 200, second.text
        assert _count(db, email) == 0

    def test_unknown_but_valid_token_is_still_200(self, client, db):
        # A correctly-signed token for an address that was never subscribed
        # (or already removed) reaches the same end-state: not subscribed.
        token = create_unsubscribe_token("never-subscribed@example.com")
        resp = client.post("/newsletter/unsubscribe", json={"token": token})
        assert resp.status_code == 200, resp.text

    def test_bad_token_returns_gentle_400(self, client, db):
        resp = client.post(
            "/newsletter/unsubscribe", json={"token": "not-a-real-token"}
        )
        assert resp.status_code == 400, resp.text
        assert "תקין" in detail_text(resp.json()["detail"])

    def test_missing_token_is_422(self, client, db):
        resp = client.post("/newsletter/unsubscribe", json={})
        assert resp.status_code == 422, resp.text


GIVEN = datetime(2026, 12, 1, 9, 0, tzinfo=timezone.utc)
EARLIER = GIVEN - timedelta(days=60)


def _leave_by_page(client, token):
    return client.post("/newsletter/unsubscribe", json={"token": token})


def _leave_by_mail_client(client, token):
    return client.post(f"{ONE_CLICK_PATH}?token={token}")


class TestTheProofOutlivesTheSubscription:
    """MEH-4467 — leaving the list deleted the only proof that the emails
    already sent had been agreed to (s. 30A)."""

    EMAIL = "reader@example.com"

    def _proofs(self, db):
        db.expire_all()
        return (
            db.query(NewsletterPastConsent)
            .order_by(NewsletterPastConsent.given_at)
            .all()
        )

    def test_a_consent_with_no_record_of_its_text_is_not_kept(self, client, db):
        """A date alone proves nothing, and must not stop her from leaving."""
        db.add(NewsletterSubscriber(email=self.EMAIL, consented_at=GIVEN))
        db.commit()
        token = create_unsubscribe_token(self.EMAIL)
        assert _leave_by_page(client, token).status_code == 200
        assert _count(db, self.EMAIL) == 0
        assert self._proofs(db) == []

    @pytest.mark.parametrize("leave", [_leave_by_page, _leave_by_mail_client])
    def test_both_ways_to_leave_keep_every_proven_consent(self, client, db, leave):
        db.add(
            NewsletterSubscriber(
                email=self.EMAIL,
                consented_at=GIVEN,
                consent_version="ads",
                earlier_consented_at=EARLIER,
                earlier_consent_version="updates",
            )
        )
        db.commit()
        token = create_unsubscribe_token(self.EMAIL)

        assert leave(client, token).status_code == 200
        assert leave(client, token).status_code == 200  # a second click adds none

        assert _count(db, self.EMAIL) == 0
        old, new = self._proofs(db)
        assert (old.consent_version, old.given_at, old.ended_at) == (
            "updates",
            EARLIER,
            GIVEN,
        )
        assert (new.email, new.consent_version, new.given_at) == (
            self.EMAIL,
            "ads",
            GIVEN,
        )
        assert new.ended_at > GIVEN

    def test_an_unproven_row_leaves_nothing_behind(self, client, db):
        _add_subscriber(db)
        _leave_by_page(client, create_unsubscribe_token(self.EMAIL))
        assert self._proofs(db) == []

    def test_the_proof_is_deleted_after_seven_years(self, db):
        now = datetime(2034, 1, 10, 3, 30, tzinfo=timezone.utc)
        for years in (6, 8):
            db.add(
                NewsletterPastConsent(
                    email=f"{years}@example.com",
                    consent_version="ads",
                    given_at=EARLIER,
                    ended_at=now - timedelta(days=365 * years),
                )
            )
        db.commit()

        result = run_purge(db, today=now.date(), now=now)

        assert result.past_consents_deleted == 1
        assert [p.email for p in self._proofs(db)] == ["6@example.com"]
