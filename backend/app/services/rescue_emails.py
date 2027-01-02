"""
MEH-2715 — the buyer's confirmation email for a reserved rescue bag.

Purpose:  One email per reservation with the pickup code, what is paid at the
          counter, the pickup window and address, and the free-cancel cutoff.
          Copy approved word for word by Sapir on 6/11/2026; the design is the
          preview she approved the same day.
Inputs:   Plain strings and ints only. It runs as a BackgroundTask after the
          request's Session is closed, so it never receives an ORM object.
Does NOT: touch the DB, decide whether to send (the route does), or retry.
          `send_email` is fail-open, so a failed send never undoes a
          reservation.
Related:  app/routers/rescue.py::create_order, app/services/auth_emails.py
          (same HTML conventions), app/services/email.py
          MEH-2952: each sender takes `test_cause` (the business or the buyer
          is a seeded test row) and send_email then sends nothing.
History:  MEH-2715 (creation) · MEH-3897 (a prepaid bag: the business's link)
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from html import escape as html_escape
from types import ModuleType
from typing import Any

from app.data.site_languages import DEFAULT_LANGUAGE
from app.market import MARKET  # MEH-4443
from app.services.buyer_language import (
    booking_words,
    email_language,
    language_site_url,
    words_in,
)
from app.services.email_branding import (
    BRAND,
    BRAND_LIGHT,
    CARD_BORDER,
    MUTED,
    SURFACE,
    TEXT,
)
from app.services.email import send_email
from app.utils.clock import ISRAEL_TZ
from app.services.email_layout import button_table
from app.services.registration_emails import _button, customer_shell, linked_name
from app.services.prepay_copy import Prepay
from app.utils.money import shekels_text
from app.models.utc_datetime import as_utc


def israel_hhmm(value: datetime) -> str:
    """A naive-UTC column value as HH:MM on the Israel clock."""
    value = as_utc(value)
    return value.astimezone(ISRAEL_TZ).strftime("%H:%M")


def israel_date(value: datetime) -> date:
    """A naive-UTC column value's calendar day on the Israel clock."""
    value = as_utc(value)
    return value.astimezone(ISRAEL_TZ).date()


def day_word(day: date, today: date, locale: str = DEFAULT_LANGUAGE) -> str:
    """MEH-3702: «היום» / «מחר» for a pickup day; "" for any other day (a
    caller that can reach one shows no word rather than a wrong one)."""
    words = booking_words(locale)
    if day == today:
        return str(words.TODAY)
    if day == today + timedelta(days=1):
        return str(words.TOMORROW)
    return ""


@dataclass(frozen=True)
class ReservationEmail:
    """What the email shows — plain values, read while the Session was open."""

    producer_name: str
    producer_id: str
    pickup_code: str
    total_agorot: int
    pickup_from: str
    pickup_until: str
    address: str
    # None = reserved after the free-cancel cutoff: no cancel line, no button
    # (MEH-2737, approved 6/11).
    cancel_until: str | None
    # MEH-4821: how many she reserved; the sum is for all of them.
    qty: int = 1
    # MEH-3593: the business's «הוראות איסוף»; None = no line.
    pickup_note: str | None = None
    # MEH-3702: day_word() of the pickup day, as the buyer reads it on the day
    # the email is written; "" = today. `cancel_day` is the same word for the
    # cutoff, empty when the cutoff falls on the day of writing.
    pickup_day: str = ""
    cancel_day: str = ""
    # MEH-3897: the business takes the money ahead through its own link; the
    # email carries the link instead of «ומשלמים X ₪» at the counter.
    prepay: Prepay | None = None
    # MEH-3897: the business marked it paid («סמן כשולם»): the reminder stops
    # asking for the money.
    paid: bool = False
    # MEH-4467: the reservation's own terms (payment_link.refund_timing):
    # "advance", "deposit" or None. A paid deposit still leaves the balance;
    # terms with no `prepay` mean the business shows no link (it took it away
    # since, or asks by a Bit number), and she may have paid already.
    timing: str | None = None
    # MEH-4467: who sells (seller_details.seller_line); "" = no line.
    seller: str = ""
    # MEH-4467: the language she reads. `seller`, `address` and the day words
    # are already in it; the business's own note is as the business wrote it.
    locale: str = DEFAULT_LANGUAGE
    about: str | None = None  # MEH-4467: the reservation, for a late send


def send_reservation_email(
    to: str, m: ReservationEmail, test_cause: bool = False
) -> None:
    subject, body, html_body = render_reservation_email(m)
    send_email(
        to,
        subject,
        body,
        html=html_body,
        test_cause=test_cause,
        kind="rescue_reserved",
        about=m.about,
    )


def render_reservation_email(
    m: ReservationEmail, subject: str | None = None
) -> tuple[str, str, str]:
    """Subject, text and HTML of the code email. `subject` is replaced by the
    morning reminder (MEH-3702), which repeats the same card under its own
    title; the confirmation passes nothing."""
    words = booking_words(m.locale)
    # A name with a line break would break the Subject header; collapse all
    # whitespace runs to one space (the body keeps the same, cleaned name).
    name = " ".join(m.producer_name.split())
    subject = subject or words.BAG_RESERVED_SUBJECT.format(business=name)
    pickup = words.BAG_PICKUP.format(
        day=m.pickup_day or words.TODAY, start=m.pickup_from, end=m.pickup_until
    )
    count = words.BAG_QUANTITY.format(count=m.qty) if m.qty > 1 else ""
    where = f", {m.address}" if m.address else ""
    note = words.PICKUP_NOTE.strip().format(note=m.pickup_note) if m.pickup_note else ""
    sum_text = shekels_text(m.total_agorot)
    price = f"{sum_text} {MARKET.currency_symbol}"
    page_url = f"{language_site_url(m.locale)}/producer/{m.producer_id}"

    # MEH-4337 (Sapir 06/12): the email states until when a booking can be
    # cancelled; it does not invite it («לא תוכלו להגיע? אפשר לבטל») and has
    # no cancel button, only a quiet link at the end.
    cancel_line = ""
    if m.cancel_until:
        at = (
            words.AT_HOUR.format(day=m.cancel_day, time=m.cancel_until)
            if m.cancel_day
            else m.cancel_until
        )
        cancel_line = words.BAG_CANCEL_UNTIL.format(at=at)
    cancel_text = (
        f"{cancel_line}\n{words.BAG_CANCEL_LINK}: {page_url}\n\n"
        if cancel_line
        else "\n"
    )
    settled = _settled_line(m, price, words)
    code_text = f"{words.BAG_CODE} {m.pickup_code}."
    if settled:
        pay_text = f"{code_text} {settled}\n"
    elif m.prepay:
        pay_text = (
            f"{code_text}\n{_prepay_text(m.prepay, m.pickup_code, price, words)}\n"
        )
    else:
        pay_text = f"{code_text} {words.BAG_SAY_AND_PAY.format(price=price)}\n"
    body = (
        f"{subject}\n\n{words.GREETING}\n"
        f"{pay_text}"
        + (f"{count}\n" if count else "")
        + f"{pickup}{where}.\n"
        + (f"{note}\n" if note else "")
        + cancel_text
        + (f"{m.seller}\n\n" if m.seller else "")
        + str(words.TEAM)
    )

    # Every value that came from a business or a user is escaped. The code,
    # the times and the price are generated by us, but escaping them costs
    # nothing and keeps the rule simple.
    e = html_escape
    subject_html = e(subject)
    address_html = f"<br>\n                {e(m.address)}" if m.address else ""
    if note:
        address_html += f"<br>\n                {e(note)}"
    cancel_html = (
        f"""\
          <tr><td style="padding:14px 22px 24px;text-align:right;font-size:13px;color:{MUTED};line-height:1.6;">{e(cancel_line)} <a href="{e(page_url)}" style="color:{MUTED};text-decoration:underline;">{e(words.BAG_CANCEL_LINK)}</a></td></tr>
"""
        if cancel_line
        else """\
          <tr><td style="padding:0 0 24px;"></td></tr>
"""
    )
    seller_html = (
        f"""\
          <tr><td style="padding:0 22px 24px;text-align:right;font-size:13px;color:{MUTED};line-height:1.6;">{e(m.seller)}</td></tr>
"""
        if m.seller
        else ""
    )
    say_and_pay = e(words.BAG_SAY_AND_PAY).format(
        price=f'<b style="color:{BRAND};">{e(sum_text)}&nbsp;{MARKET.currency_symbol}</b>'
    )
    pay_html = (
        f"""\
            <div style="font-size:16px;color:{TEXT};margin:12px 0 0;line-height:1.6;">{e(settled)}</div>"""
        if settled
        else _prepay_html(m.prepay, m.pickup_code, price, words)
        if m.prepay
        else f"""\
            <div style="font-size:16px;color:{TEXT};margin:12px 0 0;line-height:1.6;">{say_and_pay}</div>"""
    )
    html_body = customer_shell(
        subject_html,
        "",
        f"""\
          <tr><td style="padding:2px 22px 6px;text-align:center;">
            <div style="font-size:14px;color:{MUTED};margin:0 0 8px;">{e(words.BAG_CODE)}</div>
            <div style="display:inline-block;background:{BRAND_LIGHT};border:2px dashed {BRAND};border-radius:12px;padding:10px 22px;font-family:Arial,Helvetica,sans-serif;font-size:44px;font-weight:bold;letter-spacing:10px;color:{TEXT};direction:ltr;">{e(m.pickup_code)}</div>
{pay_html}
          </td></tr>
          <tr><td style="padding:16px 22px 4px;">
            <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:{SURFACE};border:1px solid {CARD_BORDER};border-radius:10px;">
              <tr><td style="padding:12px 14px;text-align:right;font-size:16px;color:{TEXT};line-height:1.7;">
                {f"{e(count)}<br>" if count else ""}{e(pickup)}{address_html}
              </td></tr>
            </table>
          </td></tr>
{cancel_html}{seller_html}
""",
        lang=m.locale,
    )
    return subject, body, html_body


def _settled_line(m: ReservationEmail, price: str, words: ModuleType) -> str | None:
    """MEH-4467: the line of a bag that is, or may be, paid ahead already;
    None = the usual ask. The bag page says the same (messages/he.json
    «confirm.paid_deposit_confirmed», «confirm.pay_rest»). A deposit's size is
    the business's, not ours, so the line gives the bag's price only."""
    if m.paid and m.timing == "deposit":
        return str(words.BAG_DEPOSIT_PAID.format(price=price))
    if m.paid:
        return str(words.BAG_PAID)
    if m.timing is not None and m.prepay is None:
        return str(words.BAG_MAYBE_PAID.format(price=price))
    return None


def _pay_lines(p: Prepay, code: str, price: str, words: ModuleType) -> list[str]:
    """[ask, via and note, at pickup]: the text email puts the link after the
    ask, the HTML a «לתשלום» button."""
    ask = words.BAG_ASK_DEPOSIT if p.deposit else words.BAG_ASK_ADVANCE
    return [
        ask.format(price=price),
        words.BAG_PAY_VIA.format(host=p.host, code=code),
        words.BAG_AT_PICKUP_DEPOSIT if p.deposit else words.BAG_AT_PICKUP_ADVANCE,
    ]


def _prepay_text(p: Prepay, code: str, price: str, words: ModuleType) -> str:
    ask, via_line, counter = _pay_lines(p, code, price, words)
    return f"{ask} {words.BAG_PAY_BUTTON}: {p.link}\n{via_line}\n{counter}"


def _prepay_html(p: Prepay, code: str, price: str, words: ModuleType) -> str:
    """MEH-3897: the ask, a «לתשלום» button to the business's link, where it
    goes, the code-in-the-note line, then what happens at the counter."""
    e = html_escape
    ask, via_line, counter = _pay_lines(p, code, price, words)
    return f"""\
            <div style="font-size:16px;color:{TEXT};margin:12px 0 0;line-height:1.6;">{e(ask)}</div>
            <div style="margin:12px 0 0;">{button_table(p.link, words.BAG_PAY_BUTTON)}</div>
            <div style="font-size:13px;color:{MUTED};margin:8px 0 0;line-height:1.6;">{e(via_line)}</div>
            <div style="font-size:16px;color:{TEXT};margin:10px 0 0;line-height:1.6;">{e(counter)}</div>"""


def business_page(producer_id: Any, locale: str = DEFAULT_LANGUAGE) -> str:
    """The business's public page, for a sentence that sends her to it."""
    return f"{language_site_url(locale)}/producer/{producer_id}"


def _page_line(name: str, page_url: str, words: ModuleType) -> str:
    """The text part of a sentence whose business name is a link."""
    return "\n" + words.PAGE_OF.format(name=name, url=page_url) if page_url else ""


def send_cancel_email(
    to: str,
    producer_name: str,
    test_cause: bool = False,
    may_have_paid: bool = False,
    page_url: str = "",
) -> None:
    """MEH-2737 — the buyer cancelled; confirm it. Copy approved word for word
    by Sapir on 6/11 (text 4). No code in it: the code is no longer valid."""
    locale = email_language(to)
    words = booking_words(locale)
    name = " ".join(producer_name.split())
    subject = words.BAG_YOU_CANCELLED_SUBJECT.format(business=name)
    line1 = words.BAG_YOU_CANCELLED.format(business=name)
    line2 = words.BAG_YOU_CANCELLED_THANKS
    if may_have_paid:
        line2 = f"{line2} {words_in(locale).paid_refund_line(name)}"
    page_url = page_url if may_have_paid else ""
    page = _page_line(name, page_url, words)
    body = f"{words.GREETING}\n{line1}\n{line2}{page}\n\n{words.TEAM}"

    e = html_escape
    html_body = customer_shell(
        e(subject),
        f"{e(line1)}<br>{linked_name(line2, name, page_url)}",
        lang=locale,
    )
    send_email(
        to,
        subject,
        body,
        html=html_body,
        test_cause=test_cause,
        kind="rescue_cancelled",
    )


def _nothing_to_do(
    name: str, may_have_paid: bool, locale: str, off_site: bool = False
) -> str:
    """«אין מה לשלם» only to a buyer who could not have paid already."""
    words = booking_words(locale)
    if not may_have_paid:
        return str(words.BAG_NOTHING_TO_PAY)
    line = f"{words.BAG_NO_NEED_TO_COME} {words_in(locale).paid_refund_line(name)}"
    return f"{line} {words.OFF_SITE_CONTACT}" if off_site else line


def _send_bag_cancelled(
    to: str, name: str, line1: str, test_cause: bool, page_url: str = ""
) -> None:
    """The «הסל ב… בוטל» card: one reason line, then the way to today's bags.
    `page_url` = the business's page, when the reason line sends her to it."""
    locale = email_language(to)
    words = booking_words(locale)
    subject = words.BAG_CANCELLED_SUBJECT.format(business=name)
    list_url = f"{language_site_url(locale)}/rescue"
    body = (
        f"{words.GREETING}\n{line1}{_page_line(name, page_url, words)}\n\n"
        f"{words.BAG_SORRY} {words.BAG_OTHERS}\n{list_url}\n\n{words.TEAM}"
    )

    e = html_escape
    html_body = customer_shell(
        e(subject),
        f"{linked_name(line1, name, page_url)}<br><br>\n{e(words.BAG_SORRY)}",
        _button(list_url, words.BAG_OTHERS, primary=True),
        lang=locale,
    )
    send_email(
        to,
        subject,
        body,
        html=html_body,
        test_cause=test_cause,
        kind="rescue_cancelled",
    )


def send_business_cancel_email(  # noqa: PLR0913 — plain data for a BackgroundTasks mail
    to: str,
    producer_name: str,
    test_cause: bool = False,
    tomorrow: bool = False,
    may_have_paid: bool = False,
    page_url: str = "",
) -> None:
    """MEH-2738 — the business cancelled today's bag, so the buyer's
    reservation went with it. Copy approved word for word by Sapir on 6/11
    (text 7). Links to today's bags elsewhere; no code, nothing to pay."""
    locale = email_language(to)
    words = booking_words(locale)
    name = " ".join(producer_name.split())
    # MEH-3702: tomorrow's bag says «מחר» (copy approved 24/11).
    why = words.BAG_CANCELLED_TOMORROW if tomorrow else words.BAG_CANCELLED_TODAY
    line1 = f"{why.format(business=name)} {_nothing_to_do(name, may_have_paid, locale)}"
    _send_bag_cancelled(
        to,
        name,
        line1,
        test_cause=test_cause,
        page_url=page_url if may_have_paid else "",
    )


def send_delisted_cancel_email(
    to: str, producer_name: str, test_cause: bool = False, may_have_paid: bool = False
) -> None:
    """MEH-3227 (D1) — the SITE took the business off (suspended, rejected,
    deleted), so its live bags went with it. «בית העסק ביטל» would be false
    here, so the reason line says the business is no longer listed — and no
    more (the group-buy precedent, MEH-2498). Copy approved by Sapir 14/11."""
    name = " ".join(producer_name.split())
    locale = email_language(to)
    why = booking_words(locale).BAG_DELISTED.format(business=name)
    line1 = f"{why} {_nothing_to_do(name, may_have_paid, locale, off_site=True)}"
    _send_bag_cancelled(to, name, line1, test_cause=test_cause)
