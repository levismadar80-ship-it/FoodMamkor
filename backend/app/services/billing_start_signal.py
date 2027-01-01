"""
Module:   billing_start_signal
Purpose:  On the 1st of each month, read the month that just ended and email
          the admin «הגיע הזמן» when enough businesses were over the paid
          threshold enough months in a row (billing_summary.START_BILLING_*).
          Before this the signal existed only on /admin/billing, so it fired
          only if someone happened to open the screen.
Touches:  reads billable_events + producers (via billing_summary.overview);
          sends one email via app.services.email.send_email (Resend,
          fail-open). Writes nothing.
Does NOT: start billing — that is pricing.BILLING_PHASE, a reviewed code
          change behind SWITCH_ON_BLOCKERS; decide the rule (that is
          billing_summary.start_ready); hold the
          scheduler (app.startup).
Related:  app/services/billing_summary.py:39-41 (the rule) ·
          app/services/admin_pending_reminder.py (the same admin-email shape).
History:  MEH-3413 (creation, 18/11/2026 — business terms §4 enforcement audit).
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy.orm import Session

from app import pricing
from app.market import MARKET  # MEH-4443
from app.config import settings
from app.services import billing_summary
from app.services.billing_summary import Month
from app.services.email import send_email
from app.utils.money import shekels_text

logger = logging.getLogger(__name__)

# Months already reported by this process. The job runs on three mornings so a
# restart over the 1st does not lose the month; this keeps it to one email.
# A restart between two of those mornings can send a second one — accepted.
_sent_months: set[str] = set()


def signal_reached(view: dict[str, Any]) -> bool:
    """The «הגיע הזמן» rule, read off one billing_summary.overview()."""
    return bool(view["start_ready"])


def build_email(view: dict[str, Any]) -> tuple[str, str]:
    """(subject, body). Admin-only email; the phrase «הגיע הזמן» is Sapir's own
    (her standing ask, 14/11/2026), the rest states the numbers."""
    count = view["businesses_over_two_months"]
    threshold = view["threshold_agorot"] // pricing.AGOROT_PER_SHEKEL
    expected = shekels_text(view["expected_commission_agorot"])
    notice_days = pricing.current_price_list().notice_days
    subject = "מהמקור - הגיע הזמן להתחיל לגבות"
    body = (
        f"בחודש {view['month']} היו {count} בתי עסק עם הזמנות בתשלום "
        f"של {threshold:,} {MARKET.currency_symbol} ומעלה, {view['start_billing_months']} חודשים ברצף "
        f"או יותר (הסף להתחלה: {view['start_billing_businesses']} בתי עסק).\n"
        f"העמלה הצפויה מכל בתי העסק בחודש הזה: {expected} {MARKET.currency_symbol}, "
        "לפי העמלה המופחתת למי שהצטרפו בתקופת ההשקה.\n\n"
        f"לפי סעיף 4 בתנאים לבתי עסק, החיוב מתחיל רק {notice_days} יום אחרי הודעה "
        "בכתב לבתי העסק.\n"
        f"הפירוט: {settings.frontend_url}/admin/billing"
    )
    return subject, body


def send_billing_start_signal(db: Session, *, month: Month | None = None) -> bool:
    """Email the admin if the month that just ended reached the signal.

    Returns True when an email was sent. Once billing is on, the signal has
    done its job and nothing is sent. It repeats every month the rule holds,
    until billing is switched on.
    """
    if pricing.billing_is_on():
        return False
    target = month or Month.current().previous()
    if target.label() in _sent_months:
        return False
    view = billing_summary.overview(db, target)
    if not signal_reached(view):
        logger.info(
            "[BILLING-SIGNAL] %s: %d business(es) over two months — no email",
            target.label(),
            view["businesses_over_two_months"],
        )
        return False
    if not settings.admin_email:
        logger.warning("[BILLING-SIGNAL] ADMIN_EMAIL not set — signal not sent")
        return False
    subject, body = build_email(view)
    send_email(settings.admin_email, subject, body, kind="admin_ops_alert")
    _sent_months.add(target.label())
    logger.info("[BILLING-SIGNAL] sent for %s", target.label())
    return True
