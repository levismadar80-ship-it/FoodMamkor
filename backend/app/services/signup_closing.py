# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   signup_closing
Purpose:  Who is told when an event or a workshop stops taking sign-ups on the
          site although it is not called off: whoever waits for a place reads
          that no email will come, and when the site took the page down,
          whoever signed up reads that it is worth asking the business.
Touches:  reads registrations; queues email.
Does NOT: change a sign-up. A page that comes back finds them as they were.
Related:  booking_cancellations.py::after_item_edit (sign-ups left the site) ·
          routers/admin_experiences.py::reject_experience (the page went down)
History:  MEH-4467 (creation)
"""

from typing import Any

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
from app.services.registration_emails import (
    send_registrant_page_down,
    send_waitlist_closed,
)


def _tell_registrants(
    db: Session,
    item: Event | Experience,
    background_tasks: BackgroundTasks,
    status: str,
    sender: Any,
) -> int:
    if not _signups_live(item):
        return 0
    waiting = [
        reg
        for reg in db.query(Registration).filter(
            _column_for(item) == item.id, Registration.status == status
        )
        if reg.email
        and not (
            reg.session_date and has_started(reg.session_date, reg.session_time)  # type: ignore[arg-type]
        )
    ]
    for reg in waiting:
        background_tasks.add_task(
            sender,
            str(reg.email),
            registrant_message(reg, item),
            test_cause=is_test_item(item),
        )
    return len(waiting)


def close_waiting_list(
    db: Session, item: Event | Experience, background_tasks: BackgroundTasks
) -> int:
    return _tell_registrants(
        db, item, background_tasks, "waitlisted", send_waitlist_closed
    )


def tell_page_down(
    db: Session, ex: Experience, background_tasks: BackgroundTasks
) -> int:
    told = _tell_registrants(
        db, ex, background_tasks, "registered", send_registrant_page_down
    )
    return told + close_waiting_list(db, ex, background_tasks)
