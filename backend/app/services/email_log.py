# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3404 PR)
"""
Module:   email_log
Purpose:  The log of emails we sent (MEH-3404): writes one row per email from
          services/email._deliver, lists the rows for the admin screen with
          whether each one arrived, and sends one again.
Touches:  PostgreSQL email_log (insert, update resent_at), email_events, users,
          producers (read); Resend `GET /emails/{id}` on a resend.
Does NOT: store the address, subject or words of an email (the privacy page
          says they are kept only until it is sent); a resend reads them back
          from Resend, which keeps a sent email about 30 days. Does NOT cover
          WhatsApp, push or the newsletter, which do not pass through
          services/email.py.
Related:  app/models/email_events.py (EmailLog, EmailEvent),
          app/routers/admin_emails.py, app/services/retention_purge.py (30
          days), app/services/user_deletion.py (rows go with the account).
History:  MEH-3404 (creation)
"""

from __future__ import annotations

import hashlib
import hmac
import logging
from datetime import datetime, timedelta
from typing import Any, Literal, NamedTuple
from uuid import UUID

from sqlalchemy import and_, func, or_, select, text, tuple_, update
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Producer, User
from app.models.email_events import EmailEvent, EmailLog
from app.sentry import capture_background_exception
from app.services.email_day_warning import warn_if_near_limit
from app.services.signup_race import canonical_email
from app.utils.clock import utc_now
from app.utils.pasted_text import search_text
from app.utils.sql import LIKE_ESCAPE, escape_like

logger = logging.getLogger(__name__)

# Every `kind` a send can carry, and whether the admin may send that email
# again. False when an old copy would be wrong or harmful:
#   - a password, code, sign-in or invite link (expired, or a secret);
#   - words tied to their day («היום», «מחר», «התפנה מקום», «חזר למלאי»);
#   - a digest, a nudge or a mailing the person can unsubscribe from;
#   - an instruction or a time a later change may have replaced: «return the
#     money», a moved event, a new pickup time.
# tests/test_meh3404_email_log.py fails when a send in the code has no kind, a
# kind that is not here, or one with no Hebrew name in admin.emails.kinds.
EMAIL_KINDS: dict[str, bool] = {
    # account
    "welcome": True,
    "verify_email": False,
    "password_reset": False,
    "password_changed": False,
    "passkey_changed": False,
    "email_changed": False,
    "duplicate_signup": False,
    "account_deleted": False,
    "admin_app_connected": False,
    "staff_invite": False,
    # A later change makes each of these untrue.
    "staff_invite_expired": False,
    "staff_news": False,
    "staff_access": False,
    "owner_invite": False,
    "owner_invite_code": False,
    "access_request": True,
    "order_destination_verify": False,
    # a business and its page
    "submission_received": True,
    "producer_approved": True,
    "producer_changes_requested": True,
    "producer_rejected": True,
    "page_merged": True,
    "owner_detach": True,
    "page_hidden": False,
    "page_back": False,
    "testimonial_decided": False,
    "category_request_answered": True,
    "owner_document_expiry": False,
    "holiday_hours": False,
    "page_freshness": False,
    "pending_nudge": False,
    "submit_nudge": False,
    "changes_reminder": False,
    # A later rename makes either one untrue.
    "name_change_approved": False,
    "name_change_rejected": False,
    "weekly_summary": False,
    "onboarding_2": False,
    "onboarding_3": False,
    "onboarding_4": False,
    "onboarding_5": False,
    "recipe_approved": True,
    "recipe_changes": True,
    "recipe_rejected": True,
    "experience_approved": True,
    "experience_changes": True,
    "experience_rejected": True,
    "kashrut_approved": True,
    "kashrut_rejected": True,
    "video_approved": True,
    "video_rejected": True,
    # A later upload or a new badge makes each of these untrue.
    "video_removed": False,
    "kashrut_removed": False,
    "certificate_approved": True,
    "certificate_rejected": True,
    "certificate_removed": False,
    "supervisor_approved": True,
    "supervisor_rejected": True,
    "supervisor_removed": False,
    "experience_taken_down": False,
    "stamp_approved": True,
    "stamp_rejected": True,
    "post_removed": True,
    "verified_given": False,
    "verified_removed": False,
    "order_copies_stopped": False,
    "review_new": False,
    "review_reply": True,
    "review_visibility": False,
    "reply_removed": True,
    "brand_post_live": True,
    "brand_post_failed": True,
    # charging: each names a sum or a last day that may have moved since
    "billing_notice": False,
    "billing_notice_reminder": False,
    "billing_track": False,
    "billing_stopped": False,
    "billing_unmarked_orders": False,
    "billing_month": False,
    "billing_last_month": False,
    "billing_report_answer": False,
    "billing_bill": False,
    "billing_bill_reminder": False,
    "whatsapp_template_alert": True,
    # orders
    "order_new_order": True,
    "order_copy": False,
    "order_business_reminder": False,
    "order_mark_reminder": False,  # untrue once the order is marked
    "order_buyer_cancelled": True,
    "order_buyer_cant_come": False,
    "order_change_accepted": True,
    "order_buyer_thanks": True,  # MEH-4867
    "order_expired": True,
    "order_change_unanswered": True,
    "order_change": False,  # its deadline passes
    "order_received": True,
    "order_confirmed": True,
    "order_ready": False,
    "order_closed": True,
    "order_no_show": True,
    "order_items_removed": True,
    "order_late": False,  # a time a later change may have replaced
    "order_edited": False,
    "order_change_asked": False,  # a request a later answer closes (MEH-4467)
    "order_answered": False,
    "order_shipped": False,
    "order_sample": False,
    "review_request": False,
    "order_repeat_skipped_business": True,
    "order_repeat_skipped_buyer": True,
    "order_repeat_stopped_business": True,
    "order_repeat_stopped_buyer": True,
    "blocked_orders_customer": True,
    "blocked_orders_business": True,
    "owner_orders_tomorrow": False,
    "prepay_refund": False,
    "cart_reminder": False,
    "slot_freed": False,
    "back_in_stock": False,
    # surprise bags
    "rescue_business": False,
    "rescue_reserved": False,
    "rescue_cancelled": False,
    "rescue_no_show": True,
    "rescue_released": True,
    "rescue_reminder": False,
    "rescue_reminder_eve": False,
    # group buys
    "group_buy_funded": True,
    "group_buy_joined": True,
    "group_buy_join_confirmed": True,
    "group_buy_goal_reached": True,
    "group_buy_below_goal": False,
    # MEH-4467: a count that moves on; the dashboard has the one of today.
    "group_buy_below_goal_business": False,
    "group_buy_back_at_goal_business": False,
    "group_buy_closed_business": True,
    "group_buy_cancelled": True,
    "group_buy_expired": True,
    "group_buy_final_price": True,
    "group_buy_waitlist_place": False,
    "group_buy_pickup_changed": False,
    "group_buy_allergens_changed": True,
    "group_buy_pickup_reminder": False,
    "group_buy_no_show": True,
    "group_buy_waitlist_closed": True,
    "group_buy_left": True,
    "group_buy_units_changed": False,  # as the two counts above
    "group_buy_final_price_business": True,
    # events and workshops
    "visitor_confirmation": True,
    "waitlist_confirmation": True,
    "waitlist_offer": False,
    "owner_new_registration": True,
    "registration_cancelled": True,
    "registration_moved": False,
    "registration_dropped": True,
    # The sign-ups may be back by the time it is sent again.
    "waitlist_closed": False,
    "signup_cancel_confirmed": True,
    "registration_updated": False,
    "pickup_updated": False,
    "registration_reminder": False,
    "registration_review_request": False,
    "workshop_below_minimum": False,
    "registration_repeat": False,
    "waitlist_personal_link": False,
    "owner_new_interest": True,
    "interest_date_opened": False,
    # delivery waitlist, suggestions, newsletter
    "delivery_city_opened": False,
    "delivery_host_confirm": False,
    "suggester_thanks": True,
    "newsletter_confirm": False,
    "newsletter_welcome": False,
    "campaign": False,
    # to the admin
    "contact_message": True,
    "admin_report": True,
    "admin_new_business": True,
    "admin_business_ready": True,
    "admin_business_resubmitted": True,
    "admin_sensitive_edit": True,
    "admin_claim_link_request": True,
    "admin_shop_request": True,
    "admin_shop_connected": True,
    "admin_ops_alert": False,
    "admin_stale_pages": False,
    "admin_digest": False,
}

# Whether an email arrived, from what Resend reported. Resend sends several
# events per email, in any order, so the first match here wins, not the newest.
Status = Literal[
    "complained", "bounced", "failed", "delivered", "delayed", "redirected", "sent"
]
_EVENT_STATUS: tuple[tuple[str, Status], ...] = (
    ("email.complained", "complained"),
    ("email.bounced", "bounced"),
    ("email.suppressed", "bounced"),
    ("email.failed", "failed"),
    ("email.clicked", "delivered"),
    ("email.delivered", "delivered"),
    ("email.delivery_delayed", "delayed"),
)
_PROBLEM_EVENTS = (
    "email.complained",
    "email.bounced",
    "email.suppressed",
    "email.failed",
)

# Sent after the account is erased; a row would keep that person for 30 more days.
_NOT_LOGGED = frozenset({"account_deleted"})

# An email that went out, or was sent again, within this window is not sent again.
# Counting the first send too stops a press on the fresh copy a resend leaves.
RESEND_COOLDOWN = timedelta(minutes=10)

# The insert's foreign key takes a share lock on the user row. A caller that
# sends while its own transaction holds that row would wait on itself forever;
# with this it loses the log row instead.
_LOCK_TIMEOUT_MS = 500

# Emails to a business that hold a customer's name, phone or address.
# tests/test_meh3404_email_log.py fails when a kind that may be sent again is
# neither here nor on its reviewed list of kinds without them.
CUSTOMER_DETAIL_KINDS = frozenset(
    {
        "access_request",
        "order_new_order",
        "order_buyer_cancelled",
        "order_change_accepted",
        "order_buyer_thanks",
        "order_expired",
        "order_change_unanswered",
        "order_repeat_skipped_business",
        "order_repeat_stopped_business",
        "blocked_orders_business",
        "group_buy_joined",
        "group_buy_funded",
        "owner_new_registration",
        "registration_cancelled",
        "owner_new_interest",
    }
)


class Account(NamedTuple):
    email: str
    producer_id: Any
    business: str | None


ResendOutcome = Literal[
    "sent", "not_found", "not_allowed", "too_soon", "unreadable", "failed"
]


def address_hash(address: str) -> str:
    """Keyed fingerprint of an address, case ignored. The server secret keeps
    a leaked table from being checked against a list of known addresses."""
    normalized = canonical_email(address)
    return hmac.new(
        settings.secret_key.encode(), f"email-log:{normalized}".encode(), hashlib.sha256
    ).hexdigest()


def _account_behind(db: Session, address: str) -> tuple[Any, Any]:
    """(account id, its business id) behind an address: the business account first when two share
    it, as routers/resend_webhook._fields picks it (Refs MEH-4259)."""
    match = (
        db.query(User.id, User.producer_id)
        .filter(func.lower(User.email) == canonical_email(address))
        .order_by(User.producer_id.is_(None), User.created_at, User.id)
        .first()
    )
    return (match[0], match[1]) if match else (None, None)


def record_send(
    to: str,
    kind: str,
    outcome: Literal["sent", "redirected", "failed"],
    *,
    response: Any = None,
    error: str | None = None,
) -> None:
    """Write the row for one email. Best-effort in its own short session: the
    email has already left or failed, so nothing here may raise."""
    if kind in _NOT_LOGGED:
        return
    try:
        from app.database import SessionLocal

        email_id = response.get("id") if isinstance(response, dict) else None
        _, _, domain = to.rpartition("@")
        with SessionLocal() as db:
            db.execute(text(f"SET LOCAL lock_timeout = {_LOCK_TIMEOUT_MS}"))
            user_id, producer_id = _account_behind(db, to)
            db.add(
                EmailLog(
                    kind=kind,
                    outcome=outcome,
                    user_id=user_id,
                    producer_id=producer_id,
                    recipient_hash=address_hash(to),
                    recipient_domain=domain.strip().lower()[:255] or None,
                    resend_email_id=str(email_id)[:64] if email_id else None,
                    error=error[:80] if error else None,
                )
            )
            db.commit()
            if outcome != "failed":
                warn_if_near_limit(db)
    except Exception as exc:  # noqa: BLE001 — a lost log row never costs an email
        # Neither call raises (capture_background_exception guards itself).
        capture_background_exception(exc, task="email_log")
        # The class only: a database error can quote the row's values.
        logger.warning(
            "[EMAIL-LOG] row or day count failed (kind=%s): %s",
            kind,
            type(exc).__name__,
        )


def _statuses(db: Session, rows: list[EmailLog]) -> dict[Any, Status]:
    ids = {str(r.resend_email_id) for r in rows if r.resend_email_id}
    seen: dict[str, set[str]] = {}
    if ids:
        for email_id, event_type in (
            db.query(EmailEvent.resend_email_id, EmailEvent.event_type)
            .filter(EmailEvent.resend_email_id.in_(ids))
            .distinct()
        ):
            seen.setdefault(email_id, set()).add(event_type)
    out: dict[Any, Status] = {}
    for row in rows:
        events = seen.get(str(row.resend_email_id), set())
        reported = next((s for e, s in _EVENT_STATUS if e in events), None)
        out[row.id] = reported if row.outcome == "sent" and reported else row.outcome  # type: ignore[assignment]
    return out


def _can_resend(row: EmailLog, status: Status, account: Account | None) -> bool:
    """A spam complaint is a «stop», so that email is never sent again. One
    with a customer's details goes again only to an account that still runs the
    same business and still has that address (it may have been detached since)."""
    if not (row.resend_email_id and EMAIL_KINDS.get(str(row.kind), False)):
        return False
    if status == "complained":
        return False
    if row.kind not in CUSTOMER_DETAIL_KINDS:
        return True
    return bool(
        account
        and account.producer_id
        and account.producer_id == row.producer_id
        and address_hash(account.email) == row.recipient_hash
    )


def _accounts(db: Session, rows: list[EmailLog]) -> dict[Any, Account]:
    ids = {r.user_id for r in rows if r.user_id}
    return {
        user_id: Account(email, producer_id, business)
        for user_id, email, producer_id, business in db.query(
            User.id, User.email, User.producer_id, Producer.name
        )
        .outerjoin(Producer, Producer.id == User.producer_id)
        .filter(User.id.in_(ids))
    }


def _matching(q: str) -> Any:
    """A full address by its fingerprint, anything else by the name of the
    business or of the account."""
    if "@" in q:
        return EmailLog.recipient_hash == address_hash(q)
    like = f"%{escape_like(q)}%"
    accounts = (
        select(User.id)
        .outerjoin(Producer, Producer.id == User.producer_id)
        .where(
            or_(
                User.name.ilike(like, escape=LIKE_ESCAPE),
                Producer.name.ilike(like, escape=LIKE_ESCAPE),
            )
        )
    )
    return EmailLog.user_id.in_(accounts)


def list_emails(  # noqa: PLR0913 — one argument per query parameter
    db: Session,
    *,
    q: str | None = None,
    problems_only: bool = False,
    before: datetime | None = None,
    before_id: UUID | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """The log, newest first; `before` + `before_id` are the last row's
    (created_at, id), the keyset cursor of GET /admin/audit-log."""
    query = db.query(EmailLog)
    text = search_text(q)
    if text:
        query = query.filter(_matching(text))
    if problems_only:
        reported = select(EmailEvent.resend_email_id).where(
            EmailEvent.event_type.in_(_PROBLEM_EVENTS),
            EmailEvent.resend_email_id.isnot(None),
        )
        query = query.filter(
            or_(
                EmailLog.outcome == "failed",
                and_(
                    EmailLog.outcome == "sent", EmailLog.resend_email_id.in_(reported)
                ),
            )
        )
    if before is not None and before_id is not None:
        query = query.filter(
            tuple_(EmailLog.created_at, EmailLog.id) < (before, before_id)
        )
    rows = (
        query.order_by(EmailLog.created_at.desc(), EmailLog.id.desc())
        .limit(limit)
        .all()
    )
    statuses = _statuses(db, rows)
    accounts = _accounts(db, rows)
    items = []
    for row in rows:
        account = accounts.get(row.user_id)
        # The account may have changed its address since: show the one the
        # email went to only when it is still the same.
        same = account and address_hash(account.email) == row.recipient_hash
        items.append(
            {
                "id": row.id,
                "created_at": row.created_at,
                "kind": row.kind,
                "recipient": account.email
                if account and same
                else f"***@{row.recipient_domain or '***'}",
                "business_name": account.business if account else None,
                "status": statuses[row.id],
                "can_resend": _can_resend(row, statuses[row.id], account),
                "resent_at": row.resent_at,
            }
        )
    return items


def _read_back(email_id: str) -> dict[str, Any] | None:
    """The email as Resend kept it, or None when it cannot be read (past
    Resend's window, or a key that may only send)."""
    from app.services.resend_client import configure_resend

    if not settings.resend_api_key:
        return None
    try:
        kept = dict(configure_resend(settings.resend_api_key).Emails.get(email_id))
    except Exception as exc:  # noqa: BLE001 — answered to the admin as a sentence
        capture_background_exception(exc, task="email_log_resend")
        logger.error("[EMAIL-LOG] Resend read failed: %s", type(exc).__name__)
        return None
    to = kept.get("to")
    first = to[0] if isinstance(to, list) and to else to
    if not first or not (kept.get("text") or kept.get("html")):
        return None
    reply_to = kept.get("reply_to")
    return {
        "to": str(first),
        "subject": str(kept.get("subject") or ""),
        "body": str(kept.get("text") or ""),
        "html": kept.get("html") or None,
        "reply_to": (reply_to[0] if reply_to else None)
        if isinstance(reply_to, list)
        else reply_to or None,
    }


def resend(db: Session, log_id: UUID) -> ResendOutcome:
    """Send one logged email again, to the address it went to. The claim is
    committed before Resend is called, so two presses send once and no database
    connection waits on Resend; a send that fails gives the claim back."""
    from app.services.email import send_email_result

    row = db.get(EmailLog, log_id)
    if row is None:
        return "not_found"
    account = _accounts(db, [row]).get(row.user_id)
    if not _can_resend(row, _statuses(db, [row])[row.id], account):
        return "not_allowed"
    email_id, kind, previous = str(row.resend_email_id), str(row.kind), row.resent_at
    now = utc_now()
    claimed = db.execute(
        update(EmailLog)
        .where(
            EmailLog.id == log_id,
            EmailLog.created_at < now - RESEND_COOLDOWN,
            or_(
                EmailLog.resent_at.is_(None),
                EmailLog.resent_at < now - RESEND_COOLDOWN,
            ),
        )
        .values(resent_at=now)
        .returning(EmailLog.id)
        .execution_options(synchronize_session=False)
    ).first()
    db.commit()
    if claimed is None:
        return "too_soon"

    kept = _read_back(email_id)
    outcome: ResendOutcome = "unreadable"
    if kept is not None:
        sent = send_email_result(**kept, kind=kind)
        outcome = "sent" if sent == "sent" else "failed"
    if outcome != "sent":
        db.execute(
            update(EmailLog)
            .where(EmailLog.id == log_id)
            .values(resent_at=previous)
            .execution_options(synchronize_session=False)
        )
        db.commit()
    return outcome


def erase_for_account(db: Session, user_id: Any, email: str) -> None:
    """Account deletion: her rows go too (no commit). By fingerprint as well,
    for an email sent before the account existed."""
    mine = [EmailLog.user_id == user_id]
    if email:
        mine.append(EmailLog.recipient_hash == address_hash(email))
    db.query(EmailLog).filter(or_(*mine)).delete(synchronize_session=False)
