"""
Module:   experience_interest
Purpose:  MEH-4019 — a workshop «בתיאום מראש» (no fixed date). While it has no
          upcoming date, «אני רוצה להשתתף» stores an 'interested' row instead
          of a sign-up, and the first date the owner opens emails each of
          them once.
Touches:  registrations (status 'interested', interest_notified_at),
          email_outbox (queued in the caller's transaction).
Does NOT: hold a place, touch participants_count or billing_ledger (an
          interest is not a booking); decide whether the workshop is open
          (routers/registrations.py::_experience_for_signup); purge old rows
          (services/retention_purge.py, INTEREST_RETENTION_DAYS = 180).
Related:  routers/registrations.py::register_for_experience ·
          routers/experiences.py::update_experience_row ·
          services/experience_sessions.py (upcoming dates)
History:  MEH-4019 (creation)
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import date, time
from html import escape as html_escape
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE
from app.models.models import Experience, Registration, User
from app.schemas.schemas import RegistrationCreate, RegistrationCreatedOut
from app.services import experience_sessions as sessions_svc
from app.services import indexnow
from app.services.booking_still_true import cause_ref
from app.services.buyer_language import (
    booking_words,
    buyer_locale,
    day_in,
    language_site_url,
)
from app.services.date_rules import has_started
from app.services.email_branding import MUTED
from app.services.email_layout import frame
from app.services.email_outbox import enqueue_email
from app.services.experience_notifications import host_test_cause
from app.services.registration_emails import Mail, _button, customer_shell
from app.services.registrations import add_missing_note, is_hers
from app.services.sanitization import unlinked
from app.utils.clock import utc_now

INTEREST_LIST_LABEL = "לרשימת המתעניינים"

# MEH-3022: nothing grows without bound — the same ceiling as a waitlist
# (registration_waitlist.WAITLIST_MAX); every row is a stranger's details.
INTEREST_MAX = 50

INTERESTED = RegistrationCreatedOut(status="interested")
# Card MEH-4018 gives no new string for this; the approved «אין יותר מקומות»
# (registrations._FULL) is reused rather than inventing copy.
_INTEREST_FULL = {"code": "interest_full", "message": "אין יותר מקומות"}


def takes_interest(ex: Experience) -> bool:
    """«בתיאום מראש» with no upcoming date: the form records an interest.
    Once the owner opens a date it is a plain per-date sign-up again."""
    return bool(ex.by_arrangement) and not sessions_svc.has_sessions(ex)


# ---------- the visitor leaves her details ----------


def _count(db: Session, ex: Experience) -> int:
    n = (
        db.query(func.count(Registration.id))
        .filter(
            Registration.experience_id == ex.id,
            Registration.status == "interested",
            # Review (MEH-4019): only those still waiting — a list that was
            # mailed must not keep the next visitors out for 180 days.
            Registration.interest_notified_at.is_(None),
        )
        .scalar()
    )
    return int(n or 0)


def _waiting_row(db: Session, ex: Experience, email: str) -> Registration | None:
    return (
        db.query(Registration)
        .filter(
            Registration.experience_id == ex.id,
            Registration.email == email,
            Registration.status == "interested",
            Registration.interest_notified_at.is_(None),
        )
        .first()
    )


@dataclass(frozen=True)
class OwnerInterestEmail:
    title: str
    name: str
    phone: str
    email: str
    party_size: int
    manage_url: str
    note: str = ""  # MEH-4467


def compose_owner_new_interest(m: OwnerInterestEmail) -> Mail:
    """Subject approved 29/11 (MEH-4018 table): «מתעניין חדש ב{שם החוויה}».
    The rows reuse the labels of the new-sign-up email."""
    title = " ".join((m.title or "").split())
    subject = f"מתעניין חדש ב{title}"
    lines = [("שם", m.name), ("טלפון", m.phone), ("מייל", m.email)]
    if m.party_size > 1:
        lines.append(("כמה אנשים", str(m.party_size)))
    if m.note:
        lines.append(("הערה", unlinked(" ".join(m.note.split()))))
    body = (
        f"{subject}\n\n"
        + "\n".join(f"{k}: {v}" for k, v in lines)
        + f"\n\n{INTEREST_LIST_LABEL}: {m.manage_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows = "<br>\n".join(f"<b>{e(k)}:</b> {e(v)}" for k, v in lines)
    button = _button(m.manage_url, INTEREST_LIST_LABEL)
    return Mail(subject, body, frame(e(subject), rows, button))


def sign_up(
    db: Session, ex: Experience, data: RegistrationCreate, locale: str | None = None
) -> RegistrationCreatedOut:
    """Record one interest and queue the owner's email; commits.

    The cap comes before the duplicate check, as capacity does in the
    sign-up route: the other order answers 201 for a listed address and 409
    for a new one. The same address twice → the same answer, nothing new."""
    if _count(db, ex) >= INTEREST_MAX:
        db.rollback()  # releases the FOR UPDATE lock on the item row
        raise HTTPException(status_code=409, detail=_INTEREST_FULL)
    waiting = _waiting_row(db, ex, str(data.email))
    if waiting is not None:
        # MEH-4467: nothing new, but her email follows the site she used last.
        add_missing_note(waiting, data)
        if is_hers(waiting, data):  # MEH-4821
            waiting.buyer_locale = locale  # type: ignore[assignment]
        db.commit()
        return INTERESTED
    reg = Registration(
        experience_id=ex.id,
        name=data.name,
        phone=data.phone,
        email=data.email,
        cancel_token=secrets.token_urlsafe(32),
        status="interested",
        party_size=data.party_size,
        note=data.note,
        buyer_locale=locale,
    )
    db.add(reg)
    db.flush()
    host = db.get(User, ex.host_user_id)
    if host is not None and host.email:
        mail = compose_owner_new_interest(
            OwnerInterestEmail(
                title=str(ex.title),
                name=str(reg.name),
                phone=str(reg.phone),
                email=str(reg.email),
                party_size=int(reg.party_size or 1),
                manage_url=f"{settings.frontend_url}/producer/dashboard/experiences",
                note=str(reg.note or ""),
            )
        )
        # MEH-3535: queued in the sign-up's own transaction.
        enqueue_email(
            db,
            "owner_new_interest",
            str(host.email),
            mail.subject,
            mail.body,
            html=mail.html,
            test_cause=host_test_cause(host),
            about=cause_ref("registration", reg.id),
        )
    db.commit()
    return INTERESTED


# ---------- the owner opens a date ----------


@dataclass(frozen=True)
class DateOpenedEmail:
    title: str
    host_name: str
    date_text: str
    item_url: str
    remove_url: str
    # MEH-4467: the language she reads. Every text above is already in it.
    locale: str = DEFAULT_LANGUAGE


def compose_date_opened(m: DateOpenedEmail) -> Mail:
    """Copy approved 29/11 (MEH-4018 table): subject «נפתח מועד ל{שם החוויה}»,
    body «בית העסק {שם העסק} פתח מועד ל{שם החוויה}: {תאריך}.», button «להרשמה»,
    footer «לא רוצים עוד עדכונים על החוויה הזו? להסרה מהעדכונים». No text a visitor
    typed goes in it (registrations.py, MEH-3373)."""
    words = booking_words(m.locale)
    title = " ".join((m.title or "").split())
    subject = words.DATE_OPENED_SUBJECT.format(title=title)
    line = words.DATE_OPENED.format(host=m.host_name, title=title, when=m.date_text)
    footer, stop = words.DATE_OPENED_NO_MORE, words.STOP_UPDATES
    body = (
        f"{words.GREETING}\n\n{line}\n\n{words.SIGN_UP}: {m.item_url}\n\n"
        f"{footer}\n{stop}: {m.remove_url}\n\n{words.TEAM}"
    )
    e = html_escape
    quiet = (
        f'<tr><td style="padding:0 22px 24px;text-align:right;font-size:13px;color:{MUTED};">'
        f'{e(footer)} <a href="{e(m.remove_url)}" style="color:{MUTED};">{e(stop)}</a></td></tr>'
    )
    button = _button(m.item_url, words.SIGN_UP)
    html = customer_shell(e(subject), e(line), button + quiet, lang=m.locale)
    return Mail(subject, body, html)


def _keys(sessions: list[dict[str, Any]] | None) -> set[tuple[date, time]]:
    return {
        (date.fromisoformat(str(s["date"])), time.fromisoformat(str(s["time"])))
        for s in sessions or []
    }


def _host_name(db: Session, ex: Experience) -> str:
    host = db.get(User, ex.host_user_id)
    business = host.producer if host else None
    return str((business.name if business else None) or (host.name if host else ""))


def page_is_up(db: Session, ex: Experience) -> bool:
    """The page a visitor's «להרשמה» opens is up: approved, active, and its
    host business live (routers/experiences.py::_is_public + is_active)."""
    host = db.get(User, ex.host_user_id)
    return (
        str(ex.status) == "approved"
        and bool(ex.is_active)
        and indexnow.is_public_business(host.producer if host else None)
    )


def _first_open_date(ex: Experience) -> tuple[date, time | None] | None:
    """The soonest date a visitor can book now, or None. MEH-4467 (7): a
    workshop that left «בתיאום מראש» for one date of its own opens a date
    too, not only one that lists dates (its event_date is a placeholder only
    while it is by arrangement)."""
    if sessions_svc.has_sessions(ex):
        return min(_keys(sessions_svc.upcoming(ex)))
    if ex.by_arrangement or ex.is_recurring or ex.event_date is None:
        return None
    day, at = ex.event_date, ex.event_time
    return None if has_started(day, at) else (day, at)  # type: ignore[arg-type, return-value]


def notify_date_opened(db: Session, ex: Experience) -> int:
    """After a write to `ex` (not committed): when the workshop is public and
    has an upcoming date, stamp and queue one email to every interested
    visitor never emailed. Returns how many were queued.

    Called after every owner / admin edit and on admin approval. Not a diff
    of one edit (review, MEH-4019): a date opened while the page was pending
    or cancelled still reaches them once it is public. Once only, ever: the
    stamp stays, so a second date, or a date removed and added again, mails
    nobody twice."""
    first = _first_open_date(ex)
    if first is None or not page_is_up(db, ex):
        return 0
    rows = (
        db.query(Registration)
        .filter(
            Registration.experience_id == ex.id,
            Registration.status == "interested",
            Registration.interest_notified_at.is_(None),
        )
        .with_for_update()
        .all()
    )
    if not rows:
        return 0
    test = host_test_cause(db.get(User, ex.host_user_id))
    host_name = _host_name(db, ex)
    now = utc_now()
    for reg in rows:
        reg.interest_notified_at = now  # type: ignore[assignment]
        locale = buyer_locale(reg)
        site = language_site_url(locale)
        m = compose_date_opened(
            DateOpenedEmail(
                title=str(ex.title),
                host_name=host_name,
                date_text=day_in(locale, *first),
                item_url=f"{site}/experiences/{ex.id}",
                remove_url=f"{site}/registration/{reg.cancel_token}",
                locale=locale,
            )
        )
        enqueue_email(
            db,
            "interest_date_opened",
            str(reg.email),
            m.subject,
            m.body,
            html=m.html,
            test_cause=test,
            about=cause_ref("registration", reg.id),
        )
    return len(rows)
