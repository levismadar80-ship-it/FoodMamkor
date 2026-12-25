"""
MEH-2763 — the three emails of the on-site sign-up form.

Purpose:  1. to the visitor: her sign-up was taken, with date, time, place,
             who hosts it and the «ביטול ההרשמה» link;
          2. to the owner: a new sign-up, with name, phone, email and
             «נשארו N מקומות» when the item has a cap;
          3. to the owner: a sign-up was cancelled.
          Subjects and the cancel-link label approved word for word by Sapir
          on 6/11/2026 (research artifact, section «גרסה גנרית», items 10–12).
Inputs:   Plain strings and ints only. Runs as a BackgroundTask after the
          request's Session is closed, so it never receives an ORM object.
Does NOT: touch the DB, decide whether to send (the router does), or retry.
          `send_email` is fail-open, so a failed send never undoes a sign-up.
          No copy here says what the owner WILL do (ADR-031).
Related:  app/routers/registrations.py, app/services/rescue_emails.py (same
          HTML shell), app/services/email.py
          MEH-2952: each sender takes `test_cause` (the business/host the
          sign-up is for is a test row) and send_email then sends nothing.
History:  MEH-2763 (creation); MEH-3535 (the sign-up emails are composed by
          compose_* and queued in the sign-up's transaction by the router;
          send_* stay for the callers that still send directly)
"""

from __future__ import annotations

from dataclasses import dataclass
from html import escape as html_escape
from typing import NamedTuple

from app.services.email import send_email
from app.services.email_layout import button_table, frame


class Mail(NamedTuple):
    """MEH-3535: one composed email, so a caller can queue it
    (services/email_outbox.enqueue_email) instead of sending it."""

    subject: str
    body: str
    html: str


def _one_line(value: str) -> str:
    """Collapse whitespace so a typed line break can't split a header."""
    return " ".join((value or "").split())


def _shell(heading: str, rows_html: str, button_html: str = "") -> str:
    """MEH-3587: the shared frame now lives in email_layout (one frame, not two)."""
    return frame(heading, rows_html, button_html)


# MEH-4337 (Sapir 06/12): a sign-up email does not invite a cancel. The link
# stays (the page behind it only cancels), as a quiet line at the end, not a
# button.
CANCEL_LABEL = "ביטול ההרשמה"
OWNER_LIST_LABEL = "לרשימת הנרשמים"
ITEM_LABEL = "לכל הפרטים"
LEAVE_WAITLIST_LABEL = "יציאה מרשימת ההמתנה"


def _quiet_link(url: str, label: str = CANCEL_LABEL) -> str:
    e = html_escape
    return (
        '<tr><td style="padding:14px 22px 24px;text-align:right;font-size:13px;">'
        f'<a href="{e(url)}" style="color:#4B4840;text-decoration:underline;">'
        f"{e(label)}</a></td></tr>"
    )


def _button(url: str, label: str, primary: bool = True) -> str:
    """The label says what the tap opens, never the event's own name (MEH-4467)."""
    return (
        '<tr><td style="padding:16px 22px 24px;text-align:center;">'
        f"{button_table(url, label, primary)}</td></tr>"
    )


@dataclass(frozen=True)
class VisitorEmail:
    """What the visitor's confirmation shows — read while the Session was open."""

    title: str
    date_text: str  # e.g. "14.11.2026"
    time_text: str  # "10:00" or ""
    place: str  # the address for a public venue or a registered visitor (MEH-4361); else the city
    host_name: str
    item_url: str
    cancel_url: str


def compose_visitor_confirmation(m: VisitorEmail) -> Mail:
    title = _one_line(m.title)
    subject = f'ההרשמה ל-"{title}" נקלטה'
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    lines = [
        ("מתי", when),
        ("איפה", m.place),
        ("בית העסק", m.host_name),
    ]
    lines = [(k, v) for k, v in lines if v]

    body = (
        f"{subject}\n\n"
        + "\n".join(f"{k}: {v}" for k, v in lines)
        + f"\n\nלפרטים: {m.item_url}\n"
        f"ביטול ההרשמה: {m.cancel_url}\n\n"
        "צוות מהמקור"
    )

    e = html_escape
    rows_html = "<br>\n".join(f"<b>{e(k)}:</b> {e(v)}" for k, v in lines)
    rows_html += (
        f'<br>\n<a href="{e(m.item_url)}" style="color:#2e6853;">{e(title)}</a>'
    )
    html = _shell(e(subject), rows_html, _quiet_link(m.cancel_url))
    return Mail(subject, body, html)


def send_visitor_confirmation(
    to: str, m: VisitorEmail, test_cause: bool = False
) -> None:
    mail = compose_visitor_confirmation(m)
    send_email(
        to,
        mail.subject,
        mail.body,
        html=mail.html,
        test_cause=test_cause,
        kind="visitor_confirmation",
    )


@dataclass(frozen=True)
class OwnerNewEmail:
    title: str
    name: str
    phone: str
    email: str
    spots_left: int | None  # None = no cap → the line is left out
    manage_url: str
    party_size: int = 1  # MEH-3315: a «כמה אנשים» line when above 1
    session_text: str = ""  # MEH-3441: «המועד: 04.12.2026, 10:00», when booked by date


def compose_owner_new_registration(m: OwnerNewEmail) -> Mail:
    title = _one_line(m.title)
    subject = f"הרשמה חדשה ל«{title}»"
    lines = [("שם", m.name), ("טלפון", m.phone), ("מייל", m.email)]
    if m.party_size > 1:
        lines.append(("כמה אנשים", str(m.party_size)))
    if m.session_text:
        lines.append(("המועד", m.session_text))
    spots = (
        ""
        if m.spots_left is None
        else "לא נשארו מקומות"
        if m.spots_left <= 0
        else "נשאר מקום אחד"
        if m.spots_left == 1
        else f"נשארו {m.spots_left} מקומות"
    )

    body = (
        f"{subject}\n\n"
        + "\n".join(f"{k}: {v}" for k, v in lines)
        + (f"\n{spots}" if spots else "")
        + f"\n\n{OWNER_LIST_LABEL}: {m.manage_url}\n\nצוות מהמקור"
    )

    e = html_escape
    rows_html = "<br>\n".join(f"<b>{e(k)}:</b> {e(v)}" for k, v in lines)
    if spots:
        rows_html += f"<br>\n<b>{e(spots)}</b>"
    html = _shell(e(subject), rows_html, _button(m.manage_url, OWNER_LIST_LABEL))
    return Mail(subject, body, html)


def send_owner_new_registration(
    to: str, m: OwnerNewEmail, test_cause: bool = False
) -> None:
    mail = compose_owner_new_registration(m)
    send_email(
        to,
        mail.subject,
        mail.body,
        html=mail.html,
        test_cause=test_cause,
        kind="owner_new_registration",
    )


@dataclass(frozen=True)
class OwnerCancelEmail:
    title: str
    name: str
    manage_url: str


def send_owner_cancellation(
    to: str, m: OwnerCancelEmail, test_cause: bool = False
) -> None:
    title = _one_line(m.title)
    subject = f"ביטול הרשמה ל«{title}»"
    body = f"{subject}\n\nשם: {m.name}\n\n{OWNER_LIST_LABEL}: {m.manage_url}\n\nצוות מהמקור"
    e = html_escape
    html = _shell(
        e(subject), f"<b>שם:</b> {e(m.name)}", _button(m.manage_url, OWNER_LIST_LABEL)
    )
    send_email(
        to,
        subject,
        body,
        html=html,
        test_cause=test_cause,
        kind="registration_cancelled",
    )


# ---------- MEH-3227 (D1): the visitor's sign-up was cancelled or moved ----------
# Copy approved by Sapir on 14/11/2026 (copy doc «קופי לאישור — ביטולים
# והודעות ללקוחות», «מאשרת הכל»). Gender-neutral (ADR-037).


@dataclass(frozen=True)
class RegistrantEmail:
    """One visitor whose sign-up changed — read while the Session was open."""

    title: str
    date_text: str
    time_text: str
    place: str
    host_name: str
    cancel_url: str  # used only by the «moved» email
    item_url: str = ""  # MEH-4357: the reminder links to the item's page


def _on(date_text: str, prefix: str) -> str:
    """« ב-<date>» — or nothing for a recurring item, whose stored date is its
    long-past first occasion (MEH-2871). Removes words, adds none."""
    return f" {prefix}{date_text}" if date_text else ""


def send_registrant_delisted(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The site took the business off, so its sign-ups were cancelled."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f'ההרשמה ל-"{title}" בוטלה'
    lines = [
        f"בית העסק {host} כבר לא מופיע במהמקור, ולכן ההרשמה שלכם "
        f'ל-"{title}"{_on(m.date_text, "ב-")} בוטלה.',
        "אם סיכמתם משהו ישירות מול בית העסק, אפשר להמשיך מולו כרגיל.",
    ]
    _send_lines(
        to,
        subject,
        lines,
        kind="registration_dropped",
        test_cause=test_cause,
    )


def send_registrant_cancelled(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The business cancelled or deleted the event, so the sign-up went with it."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f'"{title}" בוטל'
    lines = [
        f'{host} ביטלו את "{title}"{_on(m.date_text, "שתוכנן ל-")}, ולכן ההרשמה שלכם '
        "בוטלה. אין צורך להגיע.",
        f"לשאלות אפשר לפנות ישירות ל{host}.",
    ]
    _send_lines(
        to,
        subject,
        lines,
        kind="registration_dropped",
        test_cause=test_cause,
    )


def send_registrant_moved(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The business moved the date or time; the sign-up stays."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f'המועד של "{title}" השתנה'
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    rows = [("מתי", when), ("איפה", m.place)]
    rows = [(k, v) for k, v in rows if v]
    intro = f'{host} שינו את המועד של "{title}".'
    outro = "ההרשמה שלכם נשארת בתוקף."
    body = (
        f"{subject}\n\n{intro}\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{outro}\n{CANCEL_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(
        f"<b>{e(k)}:</b> {e(v)}" for k, v in rows
    )
    rows_html += f"<br><br>\n{e(outro)}"
    html = _shell(e(subject), rows_html, _quiet_link(m.cancel_url))
    send_email(
        to, subject, body, html=html, test_cause=test_cause, kind="registration_moved"
    )


def send_registrant_course_changed(
    to: str,
    m: RegistrantEmail,
    test_cause: bool = False,
    *,
    meetings: tuple[str, ...] = (),
) -> None:
    """MEH-3898: the business changed a course's meetings (not only the first,
    which ``send_registrant_moved`` covers); the sign-up for the whole course
    stays. ``meetings`` is the new list, already formatted."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f'המפגשים של "{title}" השתנו'
    intro = f'{host} עדכנו את המפגשים של "{title}". אלה המפגשים עכשיו:'
    rows = [f"מפגש {i}: {when}" for i, when in enumerate(meetings, 1)]
    if m.place:
        rows.append(f"איפה: {m.place}")
    outro = "ההרשמה שלכם לקורס נשארת בתוקף."
    body = (
        f"{subject}\n\n{intro}\n"
        + "\n".join(rows)
        + f"\n\n{outro}\n{CANCEL_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(e(r) for r in rows)
    rows_html += f"<br><br>\n{e(outro)}"
    html = _shell(e(subject), rows_html, _quiet_link(m.cancel_url))
    send_email(
        to, subject, body, html=html, test_cause=test_cause, kind="registration_moved"
    )


def send_registration_reminder(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """MEH-3312: the evening before, a reminder with the time, the place and
    the cancel link (MEH-4337: a quiet line, not an invitation)."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f'תזכורת: "{title}" מחר'
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    rows = [("מתי", when), ("איפה", m.place), ("בית העסק", host)]
    rows = [(k, v) for k, v in rows if v]
    intro = f'מחכים לכם מחר ב"{title}".'
    body = (
        f"{subject}\n\n{intro}\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{CANCEL_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(
        f"<b>{e(k)}:</b> {e(v)}" for k, v in rows
    )
    # MEH-4357: the reminder links to the item's page, as the confirmation does.
    if m.item_url:
        rows_html += (
            f'<br>\n<a href="{e(m.item_url)}" style="color:#2e6853;">{e(title)}</a>'
        )
    html = _shell(e(subject), rows_html, _quiet_link(m.cancel_url))
    send_email(
        to,
        subject,
        body,
        html=html,
        test_cause=test_cause,
        kind="registration_reminder",
    )


def send_registrant_method_changed(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """MEH-3310: the business stopped taking sign-ups on the site; hers stays."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f'עדכון על ההרשמה ל"{title}"'
    lines = [
        f'ההרשמות ל"{title}" אצל {host} כבר לא נעשות דרך מהמקור.',
        "ההרשמה שלכם נשארת בתוקף, ובית העסק רואה אותה ברשימת הנרשמים.",
        f"לשאלות אפשר לפנות ישירות ל{host}.",
        f"{CANCEL_LABEL}: {m.cancel_url}",
    ]
    _send_lines(
        to,
        subject,
        lines,
        kind="registration_updated",
        test_cause=test_cause,
    )


def _send_lines(
    to: str, subject: str, lines: list[str], *, kind: str, test_cause: bool
) -> None:
    body = f"{subject}\n\n" + "\n".join(lines) + "\n\nצוות מהמקור"
    e = html_escape
    html = _shell(e(subject), "<br>\n".join(e(x) for x in lines))
    send_email(to, subject, body, html=html, test_cause=test_cause, kind=kind)


# ---------- MEH-3314: the waitlist ----------


def _rows(m: VisitorEmail | RegistrantEmail) -> list[tuple[str, str]]:
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    rows = [("מתי", when), ("איפה", m.place), ("בית העסק", m.host_name)]
    return [(k, v) for k, v in rows if v]


def compose_waitlist_confirmation(m: VisitorEmail) -> Mail:
    """She joined the waitlist of a full item. The link takes her off it."""
    title = _one_line(m.title)
    subject = f'נכנסתם לרשימת ההמתנה ל-"{title}"'
    rows = _rows(m)
    note = "כרגע אין מקומות. אם יתפנה מקום, נשלח מייל לראשונים ברשימה עם קישור להרשמה."
    body = (
        f"{subject}\n\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{note}\n\nלפרטים: {m.item_url}\n"
        f"{LEAVE_WAITLIST_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = "<br>\n".join(f"<b>{e(k)}:</b> {e(v)}" for k, v in rows)
    rows_html += f"<br><br>\n{e(note)}"
    # The button opens the event; leaving the list is the quiet line under it.
    links = _button(m.item_url, ITEM_LABEL) + _quiet_link(
        m.cancel_url, LEAVE_WAITLIST_LABEL
    )
    html = _shell(e(subject), rows_html, links)
    return Mail(subject, body, html)


def send_waitlist_confirmation(
    to: str, m: VisitorEmail, test_cause: bool = False
) -> None:
    mail = compose_waitlist_confirmation(m)
    send_email(
        to,
        mail.subject,
        mail.body,
        html=mail.html,
        test_cause=test_cause,
        kind="waitlist_confirmation",
    )


def send_waitlist_offer(
    to: str, m: RegistrantEmail, item_url: str, test_cause: bool = False
) -> None:
    """A sign-up was cancelled and she is first on the waitlist. The spot is
    not held: the page is open to everyone, so the email says so."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f'התפנה מקום ב-"{title}"'
    rows = [(k, v) for k, v in _rows(m) if k != "בית העסק"]
    intro = f'התפנה מקום ב-"{title}" אצל {host}.'
    note = "המקום פתוח לכל מי שנכנס לדף, ולכן כדאי להירשם בהקדם."
    # MEH-4337: the way off the list stays, as a quiet line, not an invitation.
    outro = f"{LEAVE_WAITLIST_LABEL}:"
    body = (
        f"{subject}\n\n{intro}\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{note}\nלהרשמה: {item_url}\n\n"
        f"{outro} {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(
        f"<b>{e(k)}:</b> {e(v)}" for k, v in rows
    )
    rows_html += f"<br><br>\n{e(note)}"
    quiet = (
        '<tr><td style="padding:0 22px 24px;text-align:right;font-size:13px;">'
        f'<a href="{e(m.cancel_url)}" style="color:#4B4840;text-decoration:underline;">'
        "יציאה מרשימת ההמתנה</a></td></tr>"
    )
    html = _shell(e(subject), rows_html, _button(item_url, "להרשמה") + quiet)
    send_email(
        to, subject, body, html=html, test_cause=test_cause, kind="waitlist_offer"
    )
