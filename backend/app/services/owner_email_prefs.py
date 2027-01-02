"""
Module:   owner_email_prefs
Purpose:  The one gate every NON-transactional email to a business passes
          (Sapir 10/12/2026, «תסדר את מה שצריך מאשרת»): a few categories, on
          by default, each with a signed «stop this» link (Google Business
          Profile's notification categories); never on Shabbat or a festival;
          at most one such email to a business per day.
Touches:  producers.email_opt_outs (read here, written by
          routers/owner_email_unsubscribe.py); reads the send stamps already
          on the producer row.
Does NOT: send anything, or cover transactional mail (an order, a
          registration, approve / reject): those have no off switch, as on
          every big site. The weekly summary keeps its own column, link and
          toggle (weekly_summary_opt_out, MEH-3079 / MEH-3212).
Related:  services/onboarding_followup.py, services/pending_nudge.py,
          services/page_freshness.py (the three senders),
          routers/owner_email_unsubscribe.py (the link's target),
          frontend/app/[locale]/unsubscribe/owner/ (the landing page),
          tests/test_owner_email_prefs.py.
History:  created 10/12/2026 (notifications audit; card pending, Linear limit).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwk import OctKey

from app.config import settings
from app.models.utc_datetime import as_utc
from app.services.hebrew_calendar import is_rest_day
from app.services.email_link_token import one_click_headers
from app.utils.clock import israel_today

# The categories a business can stop, modelled on Google Business Profile's
# notifications settings («Features and tips», «Business info alerts»,
# «Customer activity»), plus the weekly numbers, which keep their own column,
# link and dashboard switch (weekly_summary_opt_out, MEH-3079 / MEH-3212) and
# so are not repeated here. A handful of categories, not
# one switch per email: that is what GBP and Airbnb do, and it keeps a future
# settings screen to four rows. What is NOT here cannot be stopped: account
# notices (approve / reject, password, claim), orders, bookings and
# registrations (Airbnb: «important notifications that can't be turned off»).
TIPS = "tips"  # onboarding series + reminders to finish the signup
INFO = "info_reminders"  # keep your details current (monthly update)
CUSTOMER_ACTIVITY = "customer_activity"  # a new review on the page
ORDER_REMINDERS = "order_reminders"  # mark an order whose time passed
KINDS: tuple[str, ...] = (TIPS, INFO, CUSTOMER_ACTIVITY, ORDER_REMINDERS)

# Which category each non-transactional send belongs to (the `kind=` its
# send_email carries). One place to look up «can this email be stopped, and
# by which switch». tests/test_owner_email_prefs.py fails when a sender sends
# a kind that is not here, or without its category's stop link.
CATALOG: dict[str, str] = {
    "onboarding_2": TIPS,
    "onboarding_3": TIPS,
    "onboarding_4": TIPS,
    "onboarding_5": TIPS,
    "pending_nudge": TIPS,
    "submit_nudge": TIPS,
    "changes_reminder": TIPS,
    "page_freshness": INFO,
    "holiday_hours": INFO,  # MEH-4568 pre-holiday hours question
    "review_new": CUSTOMER_ACTIVITY,
    "order_mark_reminder": ORDER_REMINDERS,
}

STOP_LINE: dict[str, str] = {
    TIPS: "להפסקת הטיפים והתזכורות להשלמת החנות שלכם",
    INFO: "להפסקת התזכורות לעדכון פרטי העסק",
    CUSTOMER_ACTIVITY: "להפסקת ההתראות על ביקורות חדשות",
    ORDER_REMINDERS: "להפסקת התזכורות לסמן הזמנות",
}
# A market organizer or a workshop host has a page here, not a shop (MEH-4467).
HOST_PAGE_TIPS_LINE = (
    "להפסקת הטיפים והתזכורות להשלמת העמוד שלכם"  # retired-ok: not a shop
)

UNSUBSCRIBE_PATH = "/unsubscribe/owner"
ONE_CLICK_PATH = "/owner-emails/unsubscribe/one-click"
SCOPE = "owner_email_unsubscribe"

# One non-transactional email per business per day. 20 h, not 24: the
# daily jobs fire at a fixed hour and a run a few minutes late must not
# push the next one a whole day.
DAILY_GAP = timedelta(hours=20)

# The stamps of every non-transactional email to a business. A stamp set in
# the last DAILY_GAP means this business already got one today.
_STAMP_COLUMNS: tuple[str, ...] = (
    "email_followup_2_sent_at",
    "email_followup_3_sent_at",
    "email_followup_4_sent_at",
    "email_followup_5_sent_at",
    "email_pending_nudge_sent_at",
    "changes_reminder_sent_at",
    "freshness_email_sent_at",
    "weekly_summary_sent_at",
)


def _signing_key() -> OctKey:
    return OctKey.import_key(settings.secret_key.encode())


def create_token(producer_id: UUID | str, kind: str) -> str:
    """A signed, non-expiring token that stops one kind for one business.
    No expiry on purpose: an old email's link must still work."""
    if kind not in KINDS:
        raise ValueError(f"unknown owner email kind: {kind}")
    payload = {"sub": str(producer_id), "scope": SCOPE, "kind": kind}
    token: str = jose_jwt.encode({"alg": settings.algorithm}, payload, _signing_key())
    return token


def decode_token(token: str) -> tuple[UUID, str] | None:
    """(producer id, kind) of a valid token, else None. Never raises."""
    try:
        claims: Any = jose_jwt.decode(
            token, _signing_key(), algorithms=[settings.algorithm]
        ).claims
    except (JoseError, ValueError):
        return None
    if claims.get("scope") != SCOPE:
        return None
    kind = claims.get("kind")
    sub = claims.get("sub")
    if kind not in KINDS or not isinstance(sub, str):
        return None
    try:
        return UUID(sub), kind
    except ValueError:
        return None


def has_stopped(producer: Any, kind: str) -> bool:
    return kind in (getattr(producer, "email_opt_outs", None) or [])


def opt_out(producer: Any, kind: str) -> bool:
    """Stop one category for this business. True when something changed."""
    if has_stopped(producer, kind):
        return False
    producer.email_opt_outs = sorted({*(producer.email_opt_outs or []), kind})
    return True


def stop_footer(
    producer_id: UUID | str, kind: str, *, host_page: bool = False
) -> tuple[str, dict[str, str]]:
    """The last line of the plain-text body, and the List-Unsubscribe
    headers (RFC 8058 one-click), for one kind. email_layout turns the
    «label: URL» line into a quiet link, not a button."""
    token = create_token(producer_id, kind)
    base = settings.frontend_url.rstrip("/")
    query = urlencode({"token": token, "kind": kind})
    label = HOST_PAGE_TIPS_LINE if host_page and kind == TIPS else STOP_LINE[kind]
    line = f"{label}: {base}{UNSUBSCRIBE_PATH}?{query}"
    return line, one_click_headers(ONE_CLICK_PATH, token)


def rest_day_today(today: date | None = None) -> bool:
    """Shabbat or a festival on the Israel calendar: no reminder goes out."""
    return is_rest_day(today or israel_today())


def mailed_recently(producer: Any, now: datetime | None = None) -> bool:
    """Whether this business already got a non-transactional email within
    DAILY_GAP. Reads the stamps already on the row, so no new state."""
    now = as_utc(now or datetime.now(timezone.utc))  # MEH-4443 C3
    for column in _STAMP_COLUMNS:
        stamp = getattr(producer, column, None)
        if stamp is None:
            continue
        stamp = as_utc(stamp)
        if now - stamp < DAILY_GAP:
            return True
    return False


def send_block_reason(
    producer: Any, kind: str, now: datetime | None = None
) -> str | None:
    """Why a scheduled, non-transactional email to this business waits, or
    None when it may go out now. The daily jobs call this per business, after
    checking rest_day_today() once per run; an event email (a new review)
    only checks has_stopped."""
    if has_stopped(producer, kind):
        return "opted_out"
    if mailed_recently(producer, now):
        return "mailed_today"
    return None
