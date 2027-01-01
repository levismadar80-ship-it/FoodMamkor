# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   email_still_true
Purpose:  One question before each send from the email queue: is this still
          true? An email can wait there for two days (a quota, a Resend
          outage), and by then she cancelled, the place was taken, the
          business was approved after all.
Touches:  reads only, except where a check says otherwise in its docstring.
Does NOT: cover an order's messages (product_order_news.still_relevant), or
          say that an email is too old (email_outbox._is_stale).
Related:  email_outbox.py::_handle (the one caller) ·
          booking_still_true.py (sign-ups, bags, group buys, waiting lists) ·
          joining_still_true.py (a business's page) ·
          models/email_outbox.py `about` (what the email is about).
History:  MEH-4467 (creation)
"""

import logging
from collections.abc import Callable
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProductOrder
from app.sentry import capture_background_exception
from app.services import booking_still_true, joining_still_true

log = logging.getLogger(__name__)

Check = Callable[[Session, Any, datetime], bool]


def _order_still_open(db: Session, row: Any, now: datetime) -> bool:
    """The business did not mark the order while its reminder waited."""
    # Lazy: product_order_actions reaches email_outbox.
    from app.services.product_order_actions import ACCEPTED_ORDER_STATUSES

    order = booking_still_true._cause(db, row, "product_order", ProductOrder)
    return order is not None and str(order.status) in ACCEPTED_ORDER_STATUSES


# kind → «still true?», asked on every attempt. A kind with no line here goes
# out as it is; tests/test_email_still_true.py makes each one say why.
CHECKS: dict[str, Check] = {
    **booking_still_true.CHECKS,
    **joining_still_true.CHECKS,
    "order_mark_reminder": _order_still_open,
}


# About her safety: never held back by a check that could not answer.
URGENT = frozenset({"group_buy_allergens_changed"})


def still_true(db: Session, row: EmailOutbox, now: datetime) -> bool | None:
    """None: the check itself failed, which is reported. The email is then asked
    about once more in two minutes (email_outbox._handle), and if there is still
    no answer it goes out: a bug here may let one late email through, never lose
    them all. In a savepoint, so a database error does not take the row's lock
    with it."""
    check = CHECKS.get(str(row.kind))
    if check is None:
        return True
    try:
        with db.begin_nested():
            return check(db, row, now)
    except Exception as exc:  # noqa: BLE001 — see the docstring
        capture_background_exception(exc, task="email_still_true")
        log.exception("[EMAIL-OUTBOX] check failed (kind=%s)", row.kind)
        return True if int(row.attempts) or row.kind in URGENT else None
