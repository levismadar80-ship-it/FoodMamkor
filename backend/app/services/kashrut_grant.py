"""
Module:   kashrut_grant
Purpose:  Turn a kashrut badge on for a business, with the expiry printed on
          its certificate. One home for the rule, used by the admin's approve
          of an owner's request and by the admin attaching a certificate
          herself.
Touches:  producers (kashrut_badges, kashrut_expires_at, kashrut_verified_at);
          reads kashrut_badge_requests (the printed dates).
          Says also whether the rabbinate certificate the other badges
          stand on is there (needs_rabbinate).
Does NOT: commit, create the request row, or notify the owner — the routes in
          backend/app/routers/admin_kashrut.py do that.
Related:  backend/app/routers/admin_kashrut.py (approve, grant) ·
          backend/app/services/kashrut_cert_proxy.py (which cert is shown).
History:  MEH-2518 (printed expiry, earlier date wins — written in the router);
          MEH-3081 (moved here verbatim so the admin grant shares it);
          MEH-4467 (needs_rabbinate; each badge's own printed date counts).
"""

from __future__ import annotations

from datetime import date, datetime, time, timezone
from typing import cast
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Producer
from app.models.models import KashrutBadgeRequest
from app.services.trust_tier import RABBINATE_CODE, VALID_BADGE_CODES
from app.utils.clock import ISRAEL_TZ


def certificate_expiry(expires_on: date) -> datetime:
    """The last moment of the printed expiry day in Israel, as the naive UTC
    the `kashrut_expires_at` column stores (it is compared against utc_now())."""
    end_of_day = datetime.combine(expires_on, time.max, tzinfo=ISRAEL_TZ)
    return end_of_day.astimezone(timezone.utc)


def _is_live(producer: Producer, now: datetime) -> bool:
    expiry = cast("datetime | None", producer.kashrut_expires_at)
    return expiry is None or expiry >= now


def printed_expiries(db: Session, producer_id: UUID) -> dict[str, date]:
    """badge code -> the expiry printed on its newest approved certificate.

    A kashrut row stores it since MEH-4467; an older row has none, and its code
    is missing here (the caller then falls back to the business's one date)."""
    rows = (
        db.query(KashrutBadgeRequest.badge_code, KashrutBadgeRequest.expires_on)
        .filter(
            KashrutBadgeRequest.producer_id == producer_id,
            KashrutBadgeRequest.status == "approved",
            KashrutBadgeRequest.badge_code.in_(sorted(VALID_BADGE_CODES)),
        )
        .order_by(KashrutBadgeRequest.created_at)
        .all()
    )
    newest = {str(code): expires_on for code, expires_on in rows}
    return {code: day for code, day in newest.items() if day is not None}


def needs_rabbinate(
    producer: Producer, badge_code: str, printed: dict[str, date], now: datetime
) -> bool:
    """True when this badge may not be turned on yet: the Kashrut (Prohibition
    of Deceit) Law 1983 lets a business call its food kosher only with a
    certificate from the local rabbinate, so a badatz, mehadrin or any other
    kashrut badge comes only on top of a live «rabanut» (MEH-4467). A
    certificate badge (organic, olive oil) is not about kashrut."""
    if badge_code == RABBINATE_CODE or badge_code not in VALID_BADGE_CODES:
        return False
    badges = cast("list[str] | None", producer.kashrut_badges) or []
    if RABBINATE_CODE not in badges:
        return True
    if RABBINATE_CODE in printed:
        return certificate_expiry(printed[RABBINATE_CODE]) < now
    return not _is_live(producer, now)


def apply_badge(
    producer: Producer,
    badge_code: str,
    expires_on: date,
    printed: dict[str, date],
    now: datetime,
) -> None:
    """Add `badge_code` and set the business's one expiry. Caller commits.

    `printed` is printed_expiries() read before this badge's row is approved."""
    current_expiry = cast("datetime | None", producer.kashrut_expires_at)
    live = _is_live(producer, now)
    dates = {code: certificate_expiry(day) for code, day in printed.items()}
    listed = list(cast("list[str] | None", producer.kashrut_badges) or [])
    # MEH-4467: a badge whose own certificate ended does not come back because
    # another one was renewed. With no printed date the business's date decides.
    badges = [
        code
        for code in listed
        if code == badge_code or (dates[code] >= now if code in dates else live)
    ]
    others = [code for code in badges if code != badge_code]
    if badge_code not in badges:
        badges.append(badge_code)
    producer.kashrut_badges = badges  # type: ignore[assignment]

    # MEH-2518: the expiry is the date printed on the certificate, never
    # approval + 365 days (which also stacked a year per extra badge). There is
    # one expiry per business, so the earliest certificate wins: the public
    # «תקף עד» must never outlast one. MEH-4467: earliest of the certificates,
    # not of the old date and the new one, so a renewal moves the date later.
    ends = [certificate_expiry(expires_on)]
    ends += [dates[code] for code in others if code in dates]
    if current_expiry is not None and any(code not in dates for code in others):
        ends.append(current_expiry)
    earliest: datetime = min(ends)
    producer.kashrut_expires_at = earliest  # type: ignore[assignment]
    producer.kashrut_verified_at = now  # type: ignore[assignment]
    # MEH-4476: a verified certificate ends «בלי תעודת כשרות», so a later
    # expiry reads as unknown, never as «she said she has none».
    producer.kashrut_none_declared_at = None  # type: ignore[assignment]


def remove_badge(
    producer: Producer, badge_code: str, printed: dict[str, date]
) -> None:
    """Take one kashrut badge down. Caller commits.

    «rabanut» takes with it any badge that has no approved row behind it: it
    cannot be revoked by itself, and it may not stand without the rabbinate."""
    listed = cast("list[str] | None", producer.kashrut_badges) or []
    badges = (
        [] if badge_code == RABBINATE_CODE else [c for c in listed if c != badge_code]
    )
    producer.kashrut_badges = badges  # type: ignore[assignment]
    if not badges:
        producer.kashrut_verified_at = None  # type: ignore[assignment]
        producer.kashrut_expires_at = None  # type: ignore[assignment]
    elif all(code in printed for code in badges):
        # The certificate that went may have been the earliest one.
        earliest: datetime = min(certificate_expiry(printed[code]) for code in badges)
        producer.kashrut_expires_at = earliest  # type: ignore[assignment]
