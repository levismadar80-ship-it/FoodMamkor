"""
Module:   kashrut_grant
Purpose:  Turn a kashrut badge on for a business, with the expiry printed on
          its certificate. One home for the rule, used by the admin's approve
          of an owner's request and by the admin attaching a certificate
          herself.
Touches:  producers (kashrut_badges, kashrut_expires_at, kashrut_verified_at).
          Says also whether the rabbinate certificate the other badges
          stand on is there (needs_rabbinate).
Does NOT: commit, create the request row, or notify the owner — the routes in
          backend/app/routers/admin_kashrut.py do that.
Related:  backend/app/routers/admin_kashrut.py (approve, grant) ·
          backend/app/services/kashrut_cert_proxy.py (which cert is shown).
History:  MEH-2518 (printed expiry, earlier date wins — written in the router);
          MEH-3081 (moved here verbatim so the admin grant shares it);
          MEH-4467 (needs_rabbinate).
"""

from __future__ import annotations

from datetime import date, datetime, time, timezone
from typing import cast

from app.models import Producer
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


def needs_rabbinate(producer: Producer, badge_code: str, now: datetime) -> bool:
    """True when this badge may not be turned on yet: the Kashrut (Prohibition
    of Deceit) Law 1983 lets a business call its food kosher only with a
    certificate from the local rabbinate, so a badatz, mehadrin or any other
    kashrut badge comes only on top of a live «rabanut» (MEH-4467). A
    certificate badge (organic, olive oil) is not about kashrut."""
    if badge_code == RABBINATE_CODE or badge_code not in VALID_BADGE_CODES:
        return False
    badges = cast("list[str] | None", producer.kashrut_badges) or []
    return RABBINATE_CODE not in badges or not _is_live(producer, now)


def apply_badge(
    producer: Producer, badge_code: str, expires_on: date, now: datetime
) -> None:
    """Add `badge_code` and set the business's one expiry. Caller commits."""
    new_expiry = certificate_expiry(expires_on)
    # The legacy model declares Column[...] attributes; read them as values.
    current_expiry = cast("datetime | None", producer.kashrut_expires_at)
    badges = list(cast("list[str] | None", producer.kashrut_badges) or [])
    other_live_badges = _is_live(producer, now) and any(
        code != badge_code for code in badges
    )

    if badge_code not in badges:
        badges.append(badge_code)
        producer.kashrut_badges = badges  # type: ignore[assignment]

    # MEH-2518: the expiry is the date printed on the certificate, never
    # approval + 365 days (which also stacked a year per extra badge). There is
    # one expiry per business, so while ANOTHER badge is still live the earlier
    # of the two dates wins — the public «תקף עד» must never outlast a
    # certificate. Approving the business's only badge (a renewal) replaces it.
    expiry = new_expiry
    if other_live_badges and current_expiry is not None:
        expiry = min(current_expiry, new_expiry)
    producer.kashrut_expires_at = expiry  # type: ignore[assignment]
    producer.kashrut_verified_at = now  # type: ignore[assignment]
    # MEH-4476: a verified certificate ends «בלי תעודת כשרות», so a later
    # expiry reads as unknown, never as «she said she has none».
    producer.kashrut_none_declared_at = None  # type: ignore[assignment]
