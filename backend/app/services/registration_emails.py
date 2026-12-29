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

from app.config import settings
from app.services.email_branding import BRAND, MUTED
from app.services.email import send_email
from app.services.email_layout import button_table, frame, greeting_html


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


# MEH-4467 (Fable's check, 24/12/2026): every email to a customer opens with
# the same greeting, quotes a name in «…», and has at most one filled button,
# named after where it goes.
GREETING = "שלום,"


def customer_shell(heading: str, rows_html: str, button_html: str = "") -> str:
    """The shared frame with the greeting above the text."""
    return frame(heading, greeting_html(GREETING) + rows_html, button_html)


def linked_name(sentence: str, name: str, url: str) -> str:
    """`sentence` escaped, with the last mention of the business as a link to
    its page: a sentence that says «פנו אליהם» has to say where."""
    before, found, after = sentence.rpartition(name) if name else ("", "", "")
    if not (url and name and found):
        return html_escape(sentence)
    e = html_escape
    return (
        f'{e(before)}<a href="{e(url)}" style="color:{BRAND};font-weight:bold;">'
        f"{e(name)}</a>{e(after)}"
    )


# MEH-4337 (Sapir 06/12): a sign-up email does not invite a cancel. The link
# stays (the page behind it only cancels), as a quiet line at the end, not a
# button.
CANCEL_LABEL = "ביטול ההרשמה"
LEAVE_LABEL = "יציאה מרשימת ההמתנה"
OWNER_LIST_LABEL = "לרשימת הנרשמים"


def _quiet_link(url: str, label: str = CANCEL_LABEL) -> str:
    e = html_escape
    return (
        '<tr><td style="padding:6px 22px 24px;text-align:right;font-size:13px;">'
        f'<a href="{e(url)}" style="color:{MUTED};text-decoration:underline;">'
        f"{e(label)}</a></td></tr>"
    )


def _button(url: str, label: str, primary: bool = True) -> str:
    """The label says what the tap opens, never the event's own name (MEH-4467)."""
    return (
        '<tr><td style="padding:16px 22px 24px;text-align:center;">'
        f"{button_table(url, label, primary)}</td></tr>"
    )


def _is_event(item_url: str) -> bool:
    return "/events/" in item_url


def _page_label(item_url: str) -> str:
    """The words the cancel page uses (he.json registration.cancel.back_*)."""
    return "לדף האירוע" if _is_event(item_url) else "לדף הסדנה"


COURSE_LABEL = "לדף הקורס"


def _page_button(item_url: str) -> str:
    return _button(item_url, _page_label(item_url), primary=True) if item_url else ""


def _more(item_url: str) -> tuple[str, str]:
    """Where to look next when the one she signed up for is off: (label, url)."""
    base = settings.frontend_url
    if _is_event(item_url):
        return "לאירועים נוספים", f"{base}/events"
    return "לסדנאות נוספות", f"{base}/experiences"


@dataclass(frozen=True)
class VisitorEmail:
    """What the visitor's confirmation shows — read while the Session was open."""

    title: str
    date_text: str  # e.g. "יום שבת, 14.11.2026"
    time_text: str  # "10:00" or ""
    place: str  # the address for a public venue or a registered visitor (MEH-4361); else the city
    host_name: str
    item_url: str
    cancel_url: str
    # MEH-4467: who sells, on a paid sign-up only (seller_details.seller_line).
    seller: str = ""


def compose_visitor_confirmation(m: VisitorEmail) -> Mail:
    title = _one_line(m.title)
    subject = f"ההרשמה ל«{title}» נקלטה"
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    lines = [
        ("מתי", when),
        ("איפה", m.place),
        ("בית העסק", m.host_name),
    ]
    lines = [(k, v) for k, v in lines if v]

    body = (
        f"{subject}\n\n{GREETING}\n"
        + "\n".join(f"{k}: {v}" for k, v in lines)
        + f"\n\n{_page_label(m.item_url)}: {m.item_url}\n"
        f"ביטול ההרשמה: {m.cancel_url}\n\n"
        + (f"{m.seller}\n\n" if m.seller else "")
        + "צוות מהמקור"
    )

    e = html_escape
    rows_html = "<br>\n".join(f"<b>{e(k)}:</b> {e(v)}" for k, v in lines)
    if m.seller:
        rows_html += f"<br><br>\n{e(m.seller)}"
    html = customer_shell(
        e(subject), rows_html, _page_button(m.item_url) + _quiet_link(m.cancel_url)
    )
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
    # MEH-4467: we cancelled it (the account was blocked), so nobody told the
    # business yet to return what the customer paid it.
    refund_note: bool = False


OWNER_CANCEL_REFUND = (
    "אם כבר קיבלתם תשלום על ההרשמה, צריך להחזיר אותו באותה דרך שבה שולם."
)


def send_owner_cancellation(
    to: str, m: OwnerCancelEmail, test_cause: bool = False
) -> None:
    title = _one_line(m.title)
    subject = f"ביטול הרשמה ל«{title}»"
    note = f"\n{OWNER_CANCEL_REFUND}" if m.refund_note else ""
    body = f"{subject}\n\nשם: {m.name}{note}\n\n{OWNER_LIST_LABEL}: {m.manage_url}\n\nצוות מהמקור"
    e = html_escape
    rows = f"<b>שם:</b> {e(m.name)}" + (f"<br>\n{e(note.strip())}" if note else "")
    html = _shell(e(subject), rows, _button(m.manage_url, OWNER_LIST_LABEL))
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
    host_url: str = ""  # MEH-4467: the business's page, "" for a private host
    was: str = ""  # MEH-4467: the day and hour before a move, for the «moved» email
    # MEH-4467: what else the same edit changed, as (label, «new (במקום old)»).
    changes: tuple[tuple[str, str], ...] = ()


def _on(date_text: str, prefix: str) -> str:
    """« ביום שישי, 08.01.2027» — or nothing for a recurring item, whose stored date is its
    long-past first occasion (MEH-2871). Removes words, adds none."""
    return f" {prefix}{date_text}" if date_text else ""


def send_registrant_delisted(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The site took the business off, so its sign-ups were cancelled."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f"ההרשמה ל«{title}» בוטלה"
    lines = [
        f"בית העסק {host} כבר לא מופיע במהמקור, ולכן ההרשמה שלכם "
        f"ל«{title}»{_on(m.date_text, 'ב')} בוטלה.",
        "אם סיכמתם משהו ישירות מול בית העסק, אפשר להמשיך מולו כרגיל.",
    ]
    _send_lines(
        to,
        subject,
        lines,
        kind="registration_dropped",
        test_cause=test_cause,
        button=_more(m.item_url),
    )


def send_registrant_cancelled(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The business cancelled or deleted the event, so the sign-up went with it."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f"«{title}» בוטל"
    lines = [
        f"{host} ביטלו את «{title}»{_on(m.date_text, 'שתוכנן ל')}, ולכן ההרשמה שלכם "
        "בוטלה. אין צורך להגיע.",
        f"לשאלות אפשר לפנות ישירות ל{host}.",
    ]
    _send_lines(
        to,
        subject,
        lines,
        kind="registration_dropped",
        test_cause=test_cause,
        contact=(host, m.host_url),
        button=_more(m.item_url),
    )


def send_registrant_moved(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The business moved the date or time; the sign-up stays."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f"המועד של «{title}» השתנה"
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    when += f" (במקום {m.was})" if when and m.was else ""
    facts = {"המועד החדש": when, "איפה": m.place} | dict(m.changes)
    rows = [(k, _one_line(v)) for k, v in facts.items() if v]
    intro = f"{host} שינו את המועד."
    outro = "ההרשמה שלכם נשארת בתוקף."
    body = (
        f"{subject}\n\n{GREETING}\n{intro}\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{outro}\n"
        + (f"{_page_label(m.item_url)}: {m.item_url}\n" if m.item_url else "")
        + f"{CANCEL_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(
        f"<b>{e(k)}:</b> {e(v)}" for k, v in rows
    )
    rows_html += f"<br><br>\n{e(outro)}"
    html = customer_shell(
        e(subject), rows_html, _page_button(m.item_url) + _quiet_link(m.cancel_url)
    )
    send_email(
        to, subject, body, html=html, test_cause=test_cause, kind="registration_moved"
    )


def send_registrant_course_changed(
    to: str,
    m: RegistrantEmail,
    test_cause: bool = False,
    *,
    meetings: tuple[str, ...] = (),
    dropped: tuple[str, ...] = (),
) -> None:
    """MEH-3898: the business changed a course's meetings (not only the first,
    which ``send_registrant_moved`` covers); the sign-up for the whole course
    stays. ``meetings`` is the new list, already formatted, each changed line
    saying what it replaces; ``dropped`` the ones that are off (MEH-4467)."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    subject = f"המפגשים של «{title}» השתנו"
    intro = f"{host} עדכנו את הקורס. אלה המפגשים עכשיו:"
    rows = [f"מפגש {i}: {when}" for i, when in enumerate(meetings, 1)]
    if dropped:
        word = "מפגש שבוטל" if len(dropped) == 1 else "מפגשים שבוטלו"
        rows.append(f"{word}: {'; '.join(dropped)}")
    facts = {"איפה": m.place} | dict(m.changes)
    rows += [f"{k}: {_one_line(v)}" for k, v in facts.items() if v]
    outro = "ההרשמה שלכם לקורס נשארת בתוקף."
    body = (
        f"{subject}\n\n{GREETING}\n{intro}\n"
        + "\n".join(rows)
        + f"\n\n{outro}\n"
        + (f"{COURSE_LABEL}: {m.item_url}\n" if m.item_url else "")
        + f"{CANCEL_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    course_button = (
        _button(m.item_url, COURSE_LABEL, primary=True) if m.item_url else ""
    )
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(e(r) for r in rows)
    rows_html += f"<br><br>\n{e(outro)}"
    html = customer_shell(
        e(subject), rows_html, course_button + _quiet_link(m.cancel_url)
    )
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
    subject = f"תזכורת: «{title}» מחר"
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    rows = [("מתי", when), ("איפה", m.place), ("בית העסק", host)]
    rows = [(k, v) for k, v in rows if v]
    intro = f"מחכים לכם מחר ב«{title}»."
    body = (
        f"{subject}\n\n{GREETING}\n{intro}\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + "\n\n"
        + (f"{_page_label(m.item_url)}: {m.item_url}\n" if m.item_url else "")
        + f"{CANCEL_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(
        f"<b>{e(k)}:</b> {e(v)}" for k, v in rows
    )
    html = customer_shell(
        e(subject), rows_html, _page_button(m.item_url) + _quiet_link(m.cancel_url)
    )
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
    subject = f"ההרשמה שלכם ל«{title}» בתוקף"
    lines = [
        f"ההרשמות ל«{title}» אצל {host} כבר לא נעשות דרך מהמקור.",
        "ההרשמה שלכם נשארת בתוקף, ובית העסק רואה אותה ברשימת הנרשמים.",
        *(f"{k}: {_one_line(v)}" for k, v in m.changes),
        f"לשאלות אפשר לפנות ישירות ל{host}.",
    ]
    _send_lines(
        to,
        subject,
        lines,
        kind="registration_updated",
        test_cause=test_cause,
        contact=(host, m.host_url),
        button=(_page_label(m.item_url), m.item_url),
        cancel_url=m.cancel_url,
    )


def send_registrant_details_changed(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """MEH-4467: the place, the price or the regular time changed; the sign-up
    stays. She decides if it still suits her, so the email says how to cancel."""
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    _send_lines(
        to,
        f"הפרטים של «{title}» השתנו",
        [
            f"{host} עדכנו את הפרטים של «{title}»:",
            *(f"{k}: {_one_line(v)}" for k, v in m.changes),
            "ההרשמה שלכם נשארת בתוקף. אם זה כבר לא מתאים, אפשר לבטל אותה כאן למטה.",
            f"לשאלות אפשר לפנות ישירות ל{host}.",
        ],
        kind="registration_updated",
        test_cause=test_cause,
        contact=(host, m.host_url),
        button=(_page_label(m.item_url), m.item_url),
        cancel_url=m.cancel_url,
    )


def send_pickup_updated(
    to: str,
    what: str,
    news: str,
    button: tuple[str, str],
    test_cause: bool = False,
) -> None:
    """MEH-4467: something about a pickup she is waiting for changed (the place,
    or the allergens of a surprise bag). `what` = the order, bag or group."""
    _send_lines(
        to,
        f"עדכון על {_one_line(what)}",
        [_one_line(news)],
        kind="pickup_updated",
        test_cause=test_cause,
        button=button,
    )


def _send_lines(  # noqa: PLR0913 — the parts of one email, all by name
    to: str,
    subject: str,
    lines: list[str],
    *,
    kind: str,
    test_cause: bool,
    button: tuple[str, str],
    contact: tuple[str, str] = ("", ""),
    cancel_url: str = "",
) -> None:
    """Sentences, then one filled `button` (label, url) and a quiet cancel link.
    `contact` = (business, its page): the last line, which sends her to the
    business, links to it."""
    label, url = button
    name, page = contact
    links = [f"לדף של {name}: {page}"] if page else []
    links += [f"{label}: {url}"] if url else []
    links += [f"{CANCEL_LABEL}: {cancel_url}"] if cancel_url else []
    body = "\n\n".join(
        [subject, "\n".join([GREETING, *lines]), "\n".join(links), "צוות מהמקור"]
    )
    e = html_escape
    sentences = [e(x) for x in lines[:-1]] + [linked_name(lines[-1], name, page)]
    html = customer_shell(
        e(subject),
        "<br>\n".join(sentences),
        (_button(url, label, primary=True) if url else "")
        + (_quiet_link(cancel_url) if cancel_url else ""),
    )
    send_email(to, subject, body, html=html, test_cause=test_cause, kind=kind)


# ---------- MEH-3314: the waitlist ----------


def _rows(m: VisitorEmail | RegistrantEmail) -> list[tuple[str, str]]:
    when = m.date_text + (f", {m.time_text}" if m.time_text else "")
    rows = [("מתי", when), ("איפה", m.place), ("בית העסק", m.host_name)]
    return [(k, v) for k, v in rows if v]


def compose_waitlist_confirmation(m: VisitorEmail) -> Mail:
    """She joined the waitlist of a full item. The link takes her off it."""
    title = _one_line(m.title)
    subject = f"נכנסתם לרשימת ההמתנה ל«{title}»"
    rows = _rows(m)
    note = "כרגע אין מקומות. אם יתפנה מקום, נשלח מייל לראשונים ברשימה עם קישור להרשמה."
    body = (
        f"{subject}\n\n{GREETING}\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{note}\n\n{_page_label(m.item_url)}: {m.item_url}\n"
        f"{LEAVE_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = "<br>\n".join(f"<b>{e(k)}:</b> {e(v)}" for k, v in rows)
    rows_html += f"<br><br>\n{e(note)}"
    html = customer_shell(
        e(subject),
        rows_html,
        _page_button(m.item_url) + _quiet_link(m.cancel_url, LEAVE_LABEL),
    )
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
    subject = f"התפנה מקום ב«{title}»"
    rows = [(k, v) for k, v in _rows(m) if k != "בית העסק"]
    intro = f"המקום אצל {host}."
    note = "המקום פתוח לכל מי שנכנס לדף, ולכן כדאי להירשם בהקדם."
    # MEH-4337: the way off the list stays, as a quiet line, not an invitation.
    body = (
        f"{subject}\n\n{GREETING}\n{intro}\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{note}\nלהרשמה: {item_url}\n\n"
        f"{LEAVE_LABEL}: {m.cancel_url}\n\nצוות מהמקור"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(
        f"<b>{e(k)}:</b> {e(v)}" for k, v in rows
    )
    rows_html += f"<br><br>\n{e(note)}"
    html = customer_shell(
        e(subject),
        rows_html,
        _button(item_url, "להרשמה", primary=True)
        + _quiet_link(m.cancel_url, LEAVE_LABEL),
    )
    send_email(
        to, subject, body, html=html, test_cause=test_cause, kind="waitlist_offer"
    )
