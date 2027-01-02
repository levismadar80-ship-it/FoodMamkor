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
from types import ModuleType
from typing import NamedTuple

from app.services.sanitization import unlinked
from app.data.site_languages import DEFAULT_LANGUAGE
from app.services.buyer_language import (
    booking_words,
    email_language,
    language_site_url,
    words_in,
)
from app.services.email_branding import BRAND, MUTED
from app.services.email import send_email
from app.services.email_layout import button_table, frame, greeting_html
from app.services.prepay_copy import BY_YOUR_TERMS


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
def customer_shell(
    heading: str, rows_html: str, button_html: str = "", lang: str = DEFAULT_LANGUAGE
) -> str:
    """The shared frame with the greeting above the text, in the reader's language."""
    hello = greeting_html(booking_words(lang).GREETING)
    return frame(heading, hello + rows_html, button_html, lang=lang)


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


OWNER_LIST_LABEL = "לרשימת הנרשמים"
OWNER_DATES_LABEL = "לעריכת המועדים"


def _quiet_link(url: str, label: str) -> str:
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


def _page_label(item_url: str, words: ModuleType) -> str:
    label = words.TO_EVENT if _is_event(item_url) else words.TO_WORKSHOP
    return str(label)


def _page_button(item_url: str, words: ModuleType) -> str:
    return _button(item_url, _page_label(item_url, words)) if item_url else ""


def _event_page_line(item_url: str, words: ModuleType) -> str:
    return f"{_page_label(item_url, words)}: {item_url}\n" if item_url else ""


def _more(item_url: str, locale: str) -> tuple[str, str]:
    """Where to look next when the one she signed up for is off: (label, url)."""
    base, words = language_site_url(locale), booking_words(locale)
    if _is_event(item_url):
        return words.MORE_EVENTS, f"{base}/events"
    return words.MORE_WORKSHOPS, f"{base}/experiences"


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
    price: str = ""  # MEH-4467: per person, on a paid sign-up only
    # MEH-4467: the language she reads. Every text above is already in it.
    locale: str = DEFAULT_LANGUAGE
    about: str | None = None  # MEH-4467: the sign-up, for a late send
    party_size: int = 1  # MEH-3315: the places she asked for
    party_changed: bool = False  # MEH-4821: a changed number is named, 1 too


def compose_visitor_confirmation(m: VisitorEmail) -> Mail:
    words = booking_words(m.locale)
    subject = words.SIGNUP_RECEIVED_SUBJECT.format(title=_one_line(m.title))
    rows = _rows(m, words) + _price_line(m, words)
    pay = str(words.PAY_THE_HOST) if m.price else ""
    body = (
        f"{subject}\n\n{words.GREETING}\n{_rows_text(rows)}\n"
        + (f"{pay}\n\n" if pay else "\n")
        + f"{_event_page_line(m.item_url, words)}"
        f"{words.SIGNUP_CANCEL}: {m.cancel_url}\n\n"
        + (f"{m.seller}\n\n" if m.seller else "")
        + words.TEAM
    )
    rows_html = _rows_html(rows) + (f"<br>\n{html_escape(pay)}" if pay else "")
    if m.seller:
        rows_html += f"<br><br>\n{html_escape(m.seller)}"
    html = customer_shell(
        html_escape(subject),
        rows_html,
        _page_button(m.item_url, words)
        + _quiet_link(m.cancel_url, words.SIGNUP_CANCEL),
        lang=m.locale,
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
    # «המועד: 04.12.2026, 10:00». Every sign-up (MEH-4821): the same event may
    # run each week under one title.
    session_text: str = ""
    about: str | None = None  # MEH-4467: the sign-up, for a late send
    note: str = ""  # MEH-4467: a «הערה» line, when she wrote one
    party_changed: bool = False  # MEH-4821: a changed number is named, 1 too


def compose_owner_new_registration(m: OwnerNewEmail) -> Mail:
    title = _one_line(m.title)
    subject = f'הרשמה חדשה ל"{title}"'
    if m.party_changed:
        # MEH-4821: not one more sign-up; the number below replaces the old one.
        subject = f'מספר האנשים השתנה בהרשמה ל"{title}"'
    lines = [("שם", m.name), ("טלפון", m.phone), ("מייל", m.email)]
    if m.party_size > 1 or m.party_changed:
        lines.append(("כמה אנשים", str(m.party_size)))
    if m.session_text:
        lines.append(("המועד", m.session_text))
    if m.note:
        # One line, so her words cannot pose as another line of this email.
        lines.append(("הערה", unlinked(_one_line(m.note))))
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
    # MEH-4821: a place that costs money says whose the refund is, as a
    # cancelled order, bag and group buy do. "" for a free one.
    refund: str = ""
    session_text: str = ""  # MEH-4821: «המועד», as in the sign-up's email


# MEH-4467: we cancelled it (the account was blocked), so nobody told the
# business yet to return what the customer paid it.
OWNER_CANCEL_REFUND = (
    "אם כבר קיבלתם תשלום על ההרשמה, צריך להחזיר אותו באותה דרך שבה שולם."
)
# She cancelled: the business's own cancellation terms decide.
SIGNUP_CANCELLED_BY_HER = f"אם כבר קיבלתם תשלום על ההרשמה, {BY_YOUR_TERMS}"


def send_owner_cancellation(
    to: str, m: OwnerCancelEmail, test_cause: bool = False
) -> None:
    title = _one_line(m.title)
    subject = f'ביטול הרשמה ל"{title}"'
    when = f"\nהמועד: {m.session_text}" if m.session_text else ""
    note = f"\n{m.refund}" if m.refund else ""
    body = f"{subject}\n\nשם: {m.name}{when}{note}\n\n{OWNER_LIST_LABEL}: {m.manage_url}\n\nצוות מהמקור"
    e = html_escape
    rows = f"<b>שם:</b> {e(m.name)}"
    if when:
        rows += f"<br>\n<b>המועד:</b> {e(m.session_text)}"
    if note:
        rows += f"<br>\n{e(note.strip())}"
    html = _shell(e(subject), rows, _button(m.manage_url, OWNER_LIST_LABEL))
    send_email(
        to,
        subject,
        body,
        html=html,
        test_cause=test_cause,
        kind="registration_cancelled",
    )


# ---------- MEH-4467: a workshop below its minimum, two evenings before ----------


def send_owner_below_minimum(  # noqa: PLR0913 — the facts of one email
    to: str,
    title: str,
    when: str,
    people: int,
    minimum: int,
    manage_url: str,
    *,
    dates_url: str = "",
    test_cause: bool = False,
) -> None:
    """`dates_url`: where one date of several is taken off. The page says the workshop opens at `minimum` sign-ups; the business
    decides whether it takes place. Copy approved by Sapir on 29/12/2026, word
    for word: change it only with a new approval."""
    title = _one_line(title)
    url, label = (
        (dates_url, OWNER_DATES_LABEL) if dates_url else (manage_url, OWNER_LIST_LABEL)
    )
    subject = f'"{title}": עוד לא הגעתם למינימום'
    facts = (
        f'הסדנה "{title}" מתקיימת {when}. '
        f"נרשמו {people}, והמינימום שקבעתם הוא {minimum}."
    )
    choice = (
        "אם היא מתקיימת בכל זאת, אין צורך לעשות דבר. אם לא, אפשר לבטל אותה "
        "בלוח הבקרה, ונשלח מייל למי שנרשמו באתר."
    )
    body = f"שלום,\n{facts}\n\n{choice}\n\n{label}: {url}\n\nצוות מהמקור"
    e = html_escape
    html = _shell(
        e(subject),
        f"{greeting_html('שלום,')}{e(facts)}<br><br>\n{e(choice)}",
        _button(url, label),
    )
    send_email(
        to,
        subject,
        body,
        html=html,
        test_cause=test_cause,
        kind="workshop_below_minimum",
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
    # MEH-4467: the language she reads. Every text above is already in it.
    locale: str = DEFAULT_LANGUAGE
    about: str | None = None  # MEH-4467: the sign-up, for a late send
    price: str = ""  # MEH-4467: per person, on a paid sign-up only
    may_have_paid: bool = False  # MEH-4467: a paid place, now cancelled
    party_size: int = 1  # MEH-3315: the places she asked for
    party_changed: bool = False  # MEH-4821: a changed number is named, 1 too


def _paid_line(m: RegistrantEmail) -> str:
    """The site holds no money and does not know who paid (terms 12.3)."""
    return str(words_in(m.locale).paid_refund_line(m.host_name))


def _with_day(sentence: str, day: str) -> str:
    """« ביום שישי, 08.01.2027» — or nothing for a recurring item, whose stored date is its
    long-past first occasion (MEH-2871). Removes words, adds none."""
    return sentence.format(day=day) if day else ""


def send_registrant_delisted(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The site took the business off, so its sign-ups were cancelled."""
    _send_off_the_site(
        to, m, booking_words(m.locale).SIGNUP_DELISTED, test_cause=test_cause
    )


def send_registrant_taken_down(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The team took one workshop off the site (MEH-4467). The host did not
    cancel it and may still hold it, so the email does not say it is off."""
    _send_off_the_site(
        to, m, booking_words(m.locale).WORKSHOP_TAKEN_DOWN, test_cause=test_cause
    )


def _send_off_the_site(to: str, m: RegistrantEmail, why: str, test_cause: bool) -> None:
    words = booking_words(m.locale)
    title = _one_line(m.title)
    lines = [
        why.format(
            host=_one_line(m.host_name),
            title=title,
            on_day=_with_day(words.SIGNUP_ON_DAY, m.date_text),
        ),
        # The page is gone, so she also gets our own address (as in a group buy).
        f"{_paid_line(m)} {words.OFF_SITE_CONTACT}"
        if m.may_have_paid
        else words.DELISTED_GO_ON,
    ]
    _send_lines(
        to,
        words.SIGNUP_CANCELLED_SUBJECT.format(title=title),
        lines,
        m.locale,
        kind="registration_dropped",
        test_cause=test_cause,
        button=_more(m.item_url, m.locale),
    )


def send_registrant_cancelled(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The business cancelled or deleted the event, so the sign-up went with it."""
    words = booking_words(m.locale)
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    lines = [
        words.ITEM_CANCELLED.format(
            host=host,
            title=title,
            planned_for=_with_day(words.SIGNUP_PLANNED_FOR, m.date_text),
        ),
        _paid_line(m) if m.may_have_paid else words.ASK_HOST.format(host=host),
    ]
    _send_lines(
        to,
        words.ITEM_CANCELLED_SUBJECT.format(title=title),
        lines,
        m.locale,
        kind="registration_dropped",
        test_cause=test_cause,
        contact=(host, m.host_url),
        button=_more(m.item_url, m.locale),
    )


def send_waitlist_closed(to: str, m: RegistrantEmail, test_cause: bool = False) -> None:
    """MEH-4467: she was promised an email when a place frees, and sign-ups
    left the site, so none will come."""
    words = booking_words(m.locale)
    title, host = _one_line(m.title), _one_line(m.host_name)
    _send_lines(
        to,
        words.WAITLIST_CLOSED_SUBJECT.format(title=title),
        [words.WAITLIST_CLOSED.format(title=title), words.ASK_HOST.format(host=host)],
        m.locale,
        kind="waitlist_closed",
        test_cause=test_cause,
        contact=(host, m.host_url),
        button=("", ""),
        about=m.about,
    )


def send_own_cancel_confirmation(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """MEH-4467: she cancelled; the written record of it."""
    words = booking_words(m.locale)
    title, host = _one_line(m.title), _one_line(m.host_name)
    done = words.SIGNUP_CANCELLED.format(
        title=title, on_day=_with_day(words.SIGNUP_ON_DAY, m.date_text)
    )
    _send_lines(
        to,
        words.SIGNUP_CANCELLED_SUBJECT.format(title=title),
        [done, _paid_line(m)] if m.may_have_paid else [done],
        m.locale,
        kind="signup_cancel_confirmed",
        test_cause=test_cause,
        contact=(host, m.host_url) if m.may_have_paid else ("", ""),
        button=("", ""),
    )


def send_registrant_moved(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """The business moved the date or time; the sign-up stays."""
    words = booking_words(m.locale)
    when = _event_when(m)
    if when and m.was:
        when = words.SIGNUP_INSTEAD.format(new=when, old=m.was)
    facts = {words.ITEM_MOVED_WHEN: when, words.PLACE: m.place} | dict(m.changes)
    _send_rows(
        to,
        words.ITEM_MOVED_SUBJECT.format(title=_one_line(m.title)),
        m,
        [(k, _one_line(v)) for k, v in facts.items() if v],
        intro=words.ITEM_MOVED.format(host=_one_line(m.host_name)),
        outro=words.SIGNUP_STANDS,
        kind="registration_moved",
        test_cause=test_cause,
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
    words = booking_words(m.locale)
    subject = words.COURSE_CHANGED_SUBJECT.format(title=_one_line(m.title))
    intro = words.COURSE_CHANGED.format(host=_one_line(m.host_name))
    rows = [
        words.COURSE_MEETING.format(number=i, when=when)
        for i, when in enumerate(meetings, 1)
    ]
    if dropped:
        one = len(dropped) == 1
        word = words.COURSE_DROPPED_ONE if one else words.COURSE_DROPPED_MANY
        rows.append(f"{word}: {'; '.join(dropped)}")
    facts = {words.PLACE: m.place} | dict(m.changes)
    rows += [f"{k}: {_one_line(v)}" for k, v in facts.items() if v]
    outro = words.COURSE_SIGNUP_STANDS
    body = (
        f"{subject}\n\n{words.GREETING}\n{intro}\n"
        + "\n".join(rows)
        + f"\n\n{outro}\n"
        + (f"{words.TO_COURSE}: {m.item_url}\n" if m.item_url else "")
        + f"{words.SIGNUP_CANCEL}: {m.cancel_url}\n\n{words.TEAM}"
    )
    e = html_escape
    course_button = _button(m.item_url, words.TO_COURSE) if m.item_url else ""
    rows_html = f"{e(intro)}<br>\n" + "<br>\n".join(e(r) for r in rows)
    rows_html += f"<br><br>\n{e(outro)}"
    html = customer_shell(
        e(subject),
        rows_html,
        course_button + _quiet_link(m.cancel_url, words.SIGNUP_CANCEL),
        lang=m.locale,
    )
    send_email(
        to,
        subject,
        body,
        html=html,
        test_cause=test_cause,
        kind="registration_moved",
        about=m.about,
    )


def send_registration_reminder(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """MEH-3312: the evening before, a reminder with the time, the place and
    the cancel link (MEH-4337: a quiet line, not an invitation)."""
    words = booking_words(m.locale)
    title = _one_line(m.title)
    _send_rows(
        to,
        words.ITEM_TOMORROW_SUBJECT.format(title=title),
        m,
        _rows(m, words) + _price_line(m, words),
        intro=words.ITEM_TOMORROW.format(title=title),
        outro=words.PAY_THE_HOST if m.price else "",
        kind="registration_reminder",
        test_cause=test_cause,
    )


def send_registration_review_request(
    to: str, m: RegistrantEmail, review_url: str, test_cause: bool = False
) -> None:
    """MEH-4467: the evening after, «איך היה?» with the way to write a review."""
    words = booking_words(m.locale)
    title = _one_line(m.title)
    _send_lines(
        to,
        words.HOW_WAS_IT_SUBJECT.format(title=title),
        [
            words.HOW_WAS_IT.format(title=title, host=_one_line(m.host_name)),
            words.REVIEW_HELPS,
        ],
        m.locale,
        kind="registration_review_request",
        test_cause=test_cause,
        button=(words.WRITE_REVIEW, review_url),
    )


def send_registrant_method_changed(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """MEH-3310: the business stopped taking sign-ups on the site; hers stays."""
    words = booking_words(m.locale)
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    lines = [
        words.SIGNUPS_MOVED_AWAY.format(title=title, host=host),
        words.SIGNUP_VALID,
        *(f"{k}: {_one_line(v)}" for k, v in m.changes),
        words.ASK_HOST.format(host=host),
    ]
    _send_lines(
        to,
        words.SIGNUP_VALID_SUBJECT.format(title=title),
        lines,
        m.locale,
        kind="registration_updated",
        test_cause=test_cause,
        contact=(host, m.host_url),
        button=(_page_label(m.item_url, words), m.item_url),
        cancel_url=m.cancel_url,
        about=m.about,
    )


def send_registrant_details_changed(
    to: str, m: RegistrantEmail, test_cause: bool = False
) -> None:
    """MEH-4467: the place, the price or the regular time changed; the sign-up
    stays. She decides if it still suits her, so the email says how to cancel."""
    words = booking_words(m.locale)
    title = _one_line(m.title)
    host = _one_line(m.host_name)
    _send_lines(
        to,
        words.ITEM_DETAILS_SUBJECT.format(title=title),
        [
            words.ITEM_DETAILS_CHANGED.format(host=host, title=title),
            *(f"{k}: {_one_line(v)}" for k, v in m.changes),
            words.SIGNUP_STANDS_OR_CANCEL,
            words.ASK_HOST.format(host=host),
        ],
        m.locale,
        kind="registration_updated",
        test_cause=test_cause,
        contact=(host, m.host_url),
        button=(_page_label(m.item_url, words), m.item_url),
        cancel_url=m.cancel_url,
        about=m.about,
    )


def send_pickup_updated(
    to: str,
    what: str,
    news: str,
    button: tuple[str, str],
    test_cause: bool = False,
) -> None:
    """MEH-4467: something about a pickup she is waiting for changed (the place,
    or the allergens of a surprise bag). `what` = the order, bag or group. The
    texts are already in the language of `to` (a CustomerEmail)."""
    locale = email_language(to)
    _send_lines(
        to,
        booking_words(locale).PICKUP_UPDATED_SUBJECT.format(what=_one_line(what)),
        [_one_line(news)],
        locale,
        kind="pickup_updated",
        test_cause=test_cause,
        button=button,
    )


def _send_rows(  # noqa: PLR0913 — the parts of one email, all by name
    to: str,
    subject: str,
    m: RegistrantEmail,
    rows: list[tuple[str, str]],
    *,
    intro: str,
    outro: str = "",
    kind: str,
    test_cause: bool,
) -> None:
    """A sentence, the facts, the item's page and a quiet cancel link."""
    words = booking_words(m.locale)
    body = (
        f"{subject}\n\n{words.GREETING}\n{intro}\n{_rows_text(rows)}\n\n"
        + (f"{outro}\n" if outro else "")
        + _event_page_line(m.item_url, words)
        + f"{words.SIGNUP_CANCEL}: {m.cancel_url}\n\n{words.TEAM}"
    )
    e = html_escape
    rows_html = f"{e(intro)}<br>\n{_rows_html(rows)}"
    if outro:
        rows_html += f"<br><br>\n{e(outro)}"
    html = customer_shell(
        e(subject),
        rows_html,
        _page_button(m.item_url, words)
        + _quiet_link(m.cancel_url, words.SIGNUP_CANCEL),
        lang=m.locale,
    )
    send_email(
        to,
        subject,
        body,
        html=html,
        test_cause=test_cause,
        kind=kind,
        about=m.about,
    )


def _send_lines(  # noqa: PLR0913 — the parts of one email, all by name
    to: str,
    subject: str,
    lines: list[str],
    locale: str,
    *,
    kind: str,
    test_cause: bool,
    button: tuple[str, str],
    contact: tuple[str, str] = ("", ""),
    cancel_url: str = "",
    about: str | None = None,
) -> None:
    """Sentences, then one filled `button` (label, url) and a quiet cancel link.
    `contact` = (business, its page): the last line, which sends her to the
    business, links to it."""
    words = booking_words(locale)
    label, url = button
    name, page = contact
    links = [words.PAGE_OF.format(name=name, url=page)] if page else []
    links += [f"{label}: {url}"] if url else []
    links += [f"{words.SIGNUP_CANCEL}: {cancel_url}"] if cancel_url else []
    body = "\n\n".join(
        [subject, "\n".join([words.GREETING, *lines]), "\n".join(links), words.TEAM]
    )
    e = html_escape
    sentences = [e(x) for x in lines[:-1]] + [linked_name(lines[-1], name, page)]
    html = customer_shell(
        e(subject),
        "<br>\n".join(sentences),
        (_button(url, label) if url else "")
        + (_quiet_link(cancel_url, words.SIGNUP_CANCEL) if cancel_url else ""),
        lang=locale,
    )
    send_email(
        to, subject, body, html=html, test_cause=test_cause, kind=kind, about=about
    )


def _event_when(m: VisitorEmail | RegistrantEmail) -> str:
    return m.date_text + (f", {m.time_text}" if m.time_text else "")


def _rows(
    m: VisitorEmail | RegistrantEmail, words: ModuleType, *, host: bool = True
) -> list[tuple[str, str]]:
    rows = [(words.WHEN, _event_when(m)), (words.PLACE, m.place)]
    if host:
        rows.append((words.HOST, _one_line(m.host_name)))
    if m.party_size > 1 or m.party_changed:  # MEH-3315: as in the business's email
        rows.append((words.HOW_MANY_PEOPLE, str(m.party_size)))
    return [(k, v) for k, v in rows if v]


def _price_line(
    m: VisitorEmail | RegistrantEmail, words: ModuleType
) -> list[tuple[str, str]]:
    return [(words.PRICE_EACH, m.price)] if m.price else []


def _rows_text(rows: list[tuple[str, str]]) -> str:
    return "\n".join(f"{k}: {v}" for k, v in rows)


def _rows_html(rows: list[tuple[str, str]]) -> str:
    e = html_escape
    return "<br>\n".join(f"<b>{e(k)}:</b> {e(v)}" for k, v in rows)


# ---------- MEH-3314: the waitlist ----------


def compose_waitlist_confirmation(m: VisitorEmail) -> Mail:
    """She joined the waitlist of a full item. The link takes her off it."""
    words = booking_words(m.locale)
    subject = words.WAITLIST_JOINED_SUBJECT.format(title=_one_line(m.title))
    rows = _rows(m, words)
    note = words.WAITLIST_JOINED
    body = (
        f"{subject}\n\n{words.GREETING}\n{_rows_text(rows)}\n\n{note}\n\n"
        f"{_event_page_line(m.item_url, words)}"
        f"{words.WAITLIST_LEAVE}: {m.cancel_url}\n\n{words.TEAM}"
    )
    html = customer_shell(
        html_escape(subject),
        f"{_rows_html(rows)}<br><br>\n{html_escape(note)}",
        _page_button(m.item_url, words)
        + _quiet_link(m.cancel_url, words.WAITLIST_LEAVE),
        lang=m.locale,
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
    words = booking_words(m.locale)
    subject = words.PLACE_FREED_SUBJECT.format(title=_one_line(m.title))
    rows = _rows(m, words, host=False)
    intro = words.PLACE_FREED.format(host=_one_line(m.host_name))
    note = words.PLACE_FREED_NOT_HELD
    # MEH-4337: the way off the list stays, as a quiet line, not an invitation.
    body = (
        f"{subject}\n\n{words.GREETING}\n{intro}\n{_rows_text(rows)}"
        f"\n\n{note}\n{words.SIGN_UP}: {item_url}\n\n"
        f"{words.WAITLIST_LEAVE}: {m.cancel_url}\n\n{words.TEAM}"
    )
    e = html_escape
    html = customer_shell(
        e(subject),
        f"{e(intro)}<br>\n{_rows_html(rows)}<br><br>\n{e(note)}",
        _button(item_url, words.SIGN_UP)
        + _quiet_link(m.cancel_url, words.WAITLIST_LEAVE),
        lang=m.locale,
    )
    send_email(
        to,
        subject,
        body,
        html=html,
        test_cause=test_cause,
        kind="waitlist_offer",
        about=m.about,
    )
