# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   registration_repeat
Purpose:  Somebody signs up again with an address that is already on the list.
          The screen gives everybody the same answer, so it cannot say that
          nothing was changed; this email does, to the address itself: the
          sign-up that stands, for how many people, and how to change it.
Touches:  email_outbox (one row for a sign-up and a day; the row's id is
          computed from both). Does not commit.
Does NOT: change the sign-up, or send anything for an address that is not on
          the list. Nothing typed in the second form is in the email.
Related:  routers/registrations.py `_signup_row` · registration_emails.py
History:  2026-12-27 (creation)
"""

from dataclasses import replace
from datetime import timedelta
from html import escape
from typing import Any
from uuid import uuid5

from sqlalchemy.orm import Session

from app.models.email_outbox import EmailOutbox
from app.models.models import Registration
from app.sentry import capture_background_exception
from app.services.booking_cancellations import _host_name_for, _message, is_test_item
from app.services.buyer_language import booking_words
from app.services.email_outbox import enqueue_email
from app.services.registration_emails import (
    Mail,
    RegistrantEmail,
    _one_line,
    _page_button,
    _page_label,
    _quiet_link,
    _rows,
    _rows_html,
    _rows_text,
    customer_shell,
)
from app.utils.clock import israel_today, utc_now

# The same form sent twice in a row: her confirmation has only just gone out.
SAME_AGAIN = timedelta(hours=1)


def compose_already_signed_up(
    m: RegistrantEmail, *, waiting: bool, party: int, noted: bool = False
) -> Mail:
    words = booking_words(m.locale)
    kept = words.REPEAT_NOTED if noted else words.REPEAT_KEPT
    subject = (
        words.REPEAT_WAITING_SUBJECT if waiting else words.REPEAT_SUBJECT
    ).format(title=_one_line(m.title))
    label = words.WAITLIST_LEAVE if waiting else words.SIGNUP_CANCEL
    change = words.REPEAT_WAITING_CHANGE if waiting else words.REPEAT_CHANGE
    # This email names the number also when it is 1, so it writes the line itself.
    facts = _rows(replace(m, party_size=1), words)
    rows = [*facts, (words.HOW_MANY_PEOPLE, str(party))]
    body = (
        f"{subject}\n\n{words.GREETING}\n{kept}\n\n{_rows_text(rows)}"
        f"\n\n{change}\n\n{_page_label(m.item_url, words)}: {m.item_url}\n"
        f"{label}: {m.cancel_url}\n\n{words.TEAM}"
    )
    html = customer_shell(
        escape(subject),
        f"{escape(kept)}<br><br>\n{_rows_html(rows)}<br><br>\n{escape(change)}",
        _page_button(m.item_url, words) + _quiet_link(m.cancel_url, label),
        lang=m.locale,
    )
    return Mail(subject, body, html)


def tell_already_signed_up(
    db: Session, reg: Registration, party_size: int, *, noted: bool = False
) -> None:
    """Queue the email in the caller's transaction, at most one for a sign-up
    and a day. `noted`: the second form added the note the first one lacked. Never fails the request it answers."""
    same = int(reg.party_size or 1) == party_size
    if same and reg.created_at > utc_now() - SAME_AGAIN:
        return
    row_id = uuid5(reg.id, f"signup-repeat:{israel_today()}")  # type: ignore[arg-type]  # a loaded row: reg.id is a UUID here
    if db.get(EmailOutbox, row_id) is not None:
        return
    item: Any = reg.event if reg.event_id else reg.experience
    try:
        facts = _message(reg, item, _host_name_for(item))
        mail = compose_already_signed_up(
            facts,
            waiting=bool(reg.status == "waitlisted"),
            party=int(reg.party_size or 1),
            noted=noted,
        )
        enqueue_email(
            db,
            "registration_repeat",
            str(reg.email),
            mail.subject,
            mail.body,
            html=mail.html,
            test_cause=is_test_item(item),
            row_id=row_id,
            about=facts.about,
        )
    except Exception as exc:  # noqa: BLE001 — reported, never raised
        capture_background_exception(exc, task="email_outbox_enqueue")
