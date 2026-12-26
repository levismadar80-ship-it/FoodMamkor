# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-2572 PR)
"""
Module:   lapsed_documents
Purpose:  The morning digest's line about a business licence, a kashrut
          certificate or an organic / olive-oil certificate whose date has
          passed: once per document, on the first digest after it lapsed. And
          one line about a licence verified with no expiry date, which would
          otherwise never lapse and never be mentioned.
Touches:  reads producers and kashrut_badge_requests; writes one
          admin_settings row (REPORTED_KEY), committed by the digest.
Does NOT: drop a badge. Each badge already lapses on its own date
          (verification_status.py, kashrut_status.py, cert_badges.py). Does
          NOT write to the owner: she gets her emails before the date
          (document_expiry_email.py). Does NOT send anything itself
          (admin_digest.send_morning_digest does).
Related:  services/draft_reminder.py (the same digest shape) ·
          services/nightly_reported.py (the saved list)
History:  MEH-2572 (creation, 23/12/2026)
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.kashrut_supervisors import ALL_SUPERVISOR_CODES
from app.models import KashrutBadgeRequest, Producer
from app.models.utc_datetime import as_utc
from app.services.cert_badges import SAME_SUBJECT
from app.services.document_expiry_email import DOCS
from app.services.nightly_reported import read_reported, stage_reported
from app.services.producer_listing import is_business
from app.services.rescue_emails import israel_date
from app.services.trust_tier import STANDALONE_CODES
from app.utils.clock import utc_now

# The documents already reported, as "producer:document:date" keys. The date is
# in the key, so a renewed document that lapses again is reported again.
REPORTED_KEY = "lapsed_documents_reported"

LICENCE = "license"
KASHRUT = "kashrut"
# Internal copy, to the admin only.
DOCUMENT_NAMES = {
    # The words of the owner's own reminder emails, for the same two documents.
    LICENCE: DOCS[LICENCE]["name"],
    KASHRUT: DOCS[KASHRUT]["name"],
    "organic-certified": "התעודה האורגנית",
    "olive-oil-lab": "בדיקת המעבדה לשמן",
    "olive-oil-board": "אישור מועצת הזית",
    # MEH-4467 «מי משגיח»: one wording for every supervising body.
    **dict.fromkeys(ALL_SUPERVISOR_CODES, "תעודת ההשגחה"),
}
BADGE_NAMES = {doc: DOCS[doc]["badge"] for doc in (LICENCE, KASHRUT)}
LINE = (
    "{document} של {business}: התוקף פג ב-{date}, ו{badge} ירד מהעמוד. לעדכון: {link}"
)

# The only document that can be verified with no date: a certificate's approval
# requires one. An exemption has no date to type.
UNDATED_LINE = (
    "{document} של {business}: אומת בלי תאריך תפוגה, ולכן לא תגיע תזכורת כשהוא יפוג."
    " אם יש ברישיון תאריך, אפשר להוסיף אותו: {link}"
)
NO_EXPIRY_DOC = "exemption"


@dataclass(frozen=True)
class LapsedDocument:
    producer_id: UUID
    business: str
    document: str
    expired_on: date

    @property
    def key(self) -> str:
        return f"{self.producer_id}:{self.document}:{self.expired_on.isoformat()}"


def find_lapsed(db: Session, *, now: datetime | None = None) -> list[LapsedDocument]:
    """Every document of a live business whose last valid day is over, oldest
    first. Only a document that gave the business a badge: a licence date
    typed without «מאומת» took nothing off the page. NULL means the date was
    never captured, never "expired"."""
    at = as_utc(now or utc_now())
    today = israel_date(at)
    found = [
        LapsedDocument(pid, str(name), LICENCE, day)
        for pid, name, day in db.query(
            Producer.id, Producer.name, Producer.license_expires_at
        ).filter(
            is_business(),
            Producer.verified_at.isnot(None),
            Producer.license_expires_at < today,
        )
    ]
    found += [
        LapsedDocument(pid, str(name), KASHRUT, israel_date(expires))
        for pid, name, expires in db.query(
            Producer.id, Producer.name, Producer.kashrut_expires_at
        ).filter(
            is_business(),
            Producer.kashrut_verified_at.isnot(None),
            Producer.kashrut_expires_at <= at,
        )
    ]
    # A renewal leaves two approved rows for one code: the later date is the
    # one the page follows (cert_badges.attach_cert_badges).
    latest = func.max(KashrutBadgeRequest.expires_on)
    rows = (
        db.query(
            Producer.id,
            Producer.name,
            KashrutBadgeRequest.badge_code,
            KashrutBadgeRequest.supervisor_name,  # two typed bodies are two documents
            latest,
        )
        .join(KashrutBadgeRequest, KashrutBadgeRequest.producer_id == Producer.id)
        .filter(
            is_business(),
            KashrutBadgeRequest.status == "approved",
            KashrutBadgeRequest.badge_code.in_(sorted(STANDALONE_CODES)),
            KashrutBadgeRequest.expires_on.isnot(None),
        )
        .group_by(
            Producer.id,
            Producer.name,
            KashrutBadgeRequest.badge_code,
            KashrutBadgeRequest.supervisor_name,
        )
        .all()
    )
    valid = {(pid, code) for pid, _, code, _, day in rows if day >= today}
    found += [
        LapsedDocument(pid, str(name), code, day)
        for pid, name, code, _, day in rows
        # The page shows one olive-oil badge: a valid lab test covers a lapsed
        # council approval, so nothing came off the page yet.
        if day < today and (pid, SAME_SUBJECT.get(code)) not in valid
    ]
    return sorted(found, key=lambda d: (d.expired_on, d.business, d.document))


def _undated_licences(db: Session) -> dict[str, tuple[UUID, str]]:
    """Reported key → business, for live businesses verified by a licence with
    no date. Verifying again is a new key."""
    rows = db.query(Producer.id, Producer.name, Producer.verified_at).filter(
        is_business(),
        Producer.verified_at.isnot(None),
        Producer.license_expires_at.is_(None),
        Producer.verification_doc_type.is_distinct_from(NO_EXPIRY_DOC),
    )
    return {
        f"{pid}:{LICENCE}:undated:{israel_date(verified).isoformat()}": (pid, str(name))
        for pid, name, verified in rows.order_by(Producer.name)
    }


def lapsed_lines(db: Session, *, now: datetime | None = None) -> list[str]:
    """One line per document not reported yet. The saved list is staged in the
    caller's transaction, so a digest that was not sent forgets nothing: the
    same lines come back the next morning."""
    documents = find_lapsed(db, now=now)
    reported = read_reported(db, REPORTED_KEY)
    fresh = [d for d in documents if d.key not in reported]
    undated = {k: v for k, v in _undated_licences(db).items() if k not in reported}
    if fresh or undated:
        # Added to, never replaced: a business that is hidden and comes back
        # must not be reported twice. It grows by one short key per lapse, and
        # a renewed document has a new date, so a new key.
        stage_reported(
            db, REPORTED_KEY, reported | {d.key for d in fresh} | undated.keys()
        )
    return [_lapsed_line(d) for d in fresh] + [
        _undated_line(pid, name) for pid, name in undated.values()
    ]


def _lapsed_line(document: LapsedDocument) -> str:
    from app.services.auth_notifications import _sanitize_wa_param

    site = settings.frontend_url.rstrip("/")
    return LINE.format(
        document=DOCUMENT_NAMES[document.document],
        badge=BADGE_NAMES.get(document.document, "התג"),
        # Typed by the owner: flattened so it cannot add a line to the email.
        business=_sanitize_wa_param(document.business),
        date=document.expired_on.strftime("%d/%m/%Y"),
        link=f"{site}/admin/producers/{document.producer_id}/edit",
    )


def _undated_line(producer_id: UUID, business: str) -> str:
    from app.services.auth_notifications import _sanitize_wa_param

    site = settings.frontend_url.rstrip("/")
    return UNDATED_LINE.format(
        document=DOCUMENT_NAMES[LICENCE],
        business=_sanitize_wa_param(business),
        link=f"{site}/admin/producers/{producer_id}/edit",
    )
