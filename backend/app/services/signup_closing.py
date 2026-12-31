# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   signup_closing
Purpose:  Who is told when an event or a workshop stops taking sign-ups on the
          site although it is not called off: whoever waits for a place reads
          that no email will come. A page that the site took down cancels its
          sign-ups instead (booking_cancellations.cancel_item_signups).
Touches:  reads registrations; queues email.
Does NOT: change a sign-up. A page that comes back finds them as they were.
Related:  booking_cancellations.py::after_item_edit (sign-ups left the site)
History:  MEH-4467 (creation)
"""

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models.models import Event, Experience, Registration
from app.services.booking_cancellations import (
    _column_for,
    _signups_live,
    is_test_item,
    registrant_message,
)
from app.services.date_rules import has_started
from app.services.registration_emails import send_waitlist_closed


def close_waiting_list(
    db: Session, item: Event | Experience, background_tasks: BackgroundTasks
) -> int:
    if not _signups_live(item):
        return 0
    waiting = [
        reg
        for reg in db.query(Registration).filter(
            _column_for(item) == item.id, Registration.status == "waitlisted"
        )
        if reg.email
        and not (
            reg.session_date and has_started(reg.session_date, reg.session_time)  # type: ignore[arg-type]  # `reg.session_date and` comes first and has_started takes a None time; mypy cannot narrow a Column[date]
        )
    ]
    for reg in waiting:
        background_tasks.add_task(
            send_waitlist_closed,
            str(reg.email),
            registrant_message(reg, item),
            test_cause=is_test_item(item),
        )
    return len(waiting)
