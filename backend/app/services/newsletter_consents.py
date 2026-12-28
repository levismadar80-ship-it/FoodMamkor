# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   newsletter_consents
Purpose:  Take an address off the mailing list and keep what it had agreed to.
          The law (s. 30A) asks whoever sent an advertising email to show that
          it was agreed to, and unsubscribing used to delete the only proof.
Touches:  newsletter_subscribers (delete), newsletter_past_consents (insert).
Does NOT: commit, or tell Resend: the caller does (newsletter_sync).
Related:  routers/marketing.py, routers/newsletter_one_click.py (the two ways
          to leave), retention_purge.py (deletes the proof after 7 years).
History:  MEH-4467 (creation, 26/12/2026).
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models.engagement import NewsletterPastConsent, NewsletterSubscriber
from app.utils.clock import utc_now


def end_subscription(db: Session, address: str) -> None:
    """Nothing happens when the address is not on the list, so a second click
    is harmless. The row is locked: of two clicks together, one keeps it."""
    row = (
        db.query(NewsletterSubscriber)
        .filter(NewsletterSubscriber.email == address)
        .with_for_update()
        .first()
    )
    if row is None:
        return
    now = utc_now()
    for given_at, version, ended_at in (
        (row.earlier_consented_at, row.earlier_consent_version, row.consented_at),
        (row.consented_at, row.consent_version, now),
    ):
        # A row from before the consent record proves nothing: not kept.
        if given_at is not None and version is not None:
            db.add(
                NewsletterPastConsent(
                    email=address,
                    consent_version=version,
                    given_at=given_at,
                    ended_at=ended_at or now,
                )
            )
    db.delete(row)
