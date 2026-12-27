# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   buyer_language
Purpose:  Which language a customer reads about her order and her account, and
          the texts in it.
Touches:  nothing.
Does NOT: choose for a business or an admin: they read Hebrew whatever
          language the customer ordered in, so only a buyer's email may ask.
Related:  app/data/site_languages.py (the list), product_order_copy.py and
          product_order_copy_en.py (the texts), product_order_outbox.py,
          product_order_repeat.py, product_order_no_show_email.py,
          auth_emails.py and auth_email_copy*.py (the account),
          notice_copy*.py (back in stock, a freed time, a cart, a block),
          booking_copy*.py (group buys, surprise bags, sign-ups)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import date, time
from importlib import import_module
from types import ModuleType
from typing import Annotated, Any

from fastapi import Query

from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES
from app.services.email_layout import text_to_html

logger = logging.getLogger(__name__)

# `?locale=en`: the page she is on, sent by the English site (frontend/lib/
# buyer-locale.js), so her emails are in English. DO NOT move it into a body: an
# order refuses a field it does not know, and a release can put the new site live
# before the new server (MEH-4575).
SiteLocale = Annotated[str | None, Query(max_length=20)]


def known_language(value: str | None) -> str | None:
    """The language the browser sent, or None: an unknown one is dropped, it
    must not cost the business an order."""
    return value if value in LANGUAGES else None


def page_language(value: str | None) -> str:
    """The language of the page a request came from. No `?locale=` is Hebrew."""
    return known_language(value) or DEFAULT_LANGUAGE


def buyer_locale(order: Any) -> str:
    """The language of the site an order was sent from, or a sign-up or a
    delivery request with no account (their `buyer_locale` column). NULL is
    Hebrew: every row from before the column, and an order the business added."""
    return page_language(getattr(order, "buyer_locale", None))


def user_language(user: Any) -> str:
    """The language of the site this account last used while signed in
    (users.locale). NULL is Hebrew. For an email she did not ask for at that
    moment: one that answers a request reads the page instead."""
    return page_language(getattr(user, "locale", None))


def words_in(locale: str) -> ModuleType:
    """The texts file of a language in LANGUAGES."""
    return import_module(f"app.services.{LANGUAGES[locale].texts}")


def buyer_words(order: Any) -> ModuleType:
    """The texts for this order's buyer."""
    return words_in(buyer_locale(order))


def account_words(locale: str) -> ModuleType:
    """The texts of the account emails in a language in LANGUAGES."""
    return import_module(f"app.services.{LANGUAGES[locale].account_texts}")


def notice_words(locale: str) -> ModuleType:
    """The texts of the emails that come later, in a language in LANGUAGES."""
    return import_module(f"app.services.{LANGUAGES[locale].notice_texts}")


def booking_words(locale: str) -> ModuleType:
    """The texts about a group buy, a surprise bag or a sign-up, in a language in
    LANGUAGES."""
    return import_module(f"app.services.{LANGUAGES[locale].booking_texts}")


class CustomerEmail(str):
    """A customer's address that knows the language she reads. One email goes to
    many people, each in her own language, and the lists of addresses pass
    through many functions; everywhere else it is the address and nothing more.
    DO NOT wrap it in str(): that drops the language."""

    locale: str

    def __new__(cls, address: Any, locale: Any = None) -> CustomerEmail:
        email = super().__new__(cls, address)
        email.locale = page_language(locale)
        return email


def email_language(address: str) -> str:
    """The language of the person behind an address; Hebrew when it is not known."""
    return address.locale if isinstance(address, CustomerEmail) else DEFAULT_LANGUAGE


# A text that is ready before its reader is known: one string for everyone, or
# one for each language.
Worded = str | dict[str, str]


def in_every_language(write: Callable[[str], str]) -> Worded:
    return {locale: write(locale) for locale in LANGUAGES}


def worded(text: Worded, locale: str) -> str:
    return text if isinstance(text, str) else text[locale]


def language_frame(address: str, subject: str, body: str) -> dict[str, Any]:
    """The `html` argument of send_email for a plain-text letter to a reader who
    does not read Hebrew; nothing for one who does: send_email frames that. A
    page that cannot be drawn must not cost the email, nor the next reader's."""
    locale = email_language(address)
    if locale == DEFAULT_LANGUAGE:
        return {}
    try:
        return {"html": text_to_html(subject, body, lang=locale)}
    except Exception:
        logger.exception("[EMAIL] no branded page in %s", locale)
        return {}


def notice_day(words: ModuleType, day: date) -> str:
    """A day in one of those emails: «יום שישי, 08.01.2027», «Friday, 08.01.2027»."""
    return f"{words.DATED_DAYS[day.weekday()]}, {day:%d.%m.%Y}"


def day_in(locale: str, day: date | None, at: time | None = None) -> str:
    """A day in a language of LANGUAGES, with its hour when there is one; ""
    without a day."""
    if day is None:
        return ""
    return notice_day(booking_words(locale), day) + (f", {at:%H:%M}" if at else "")


def language_prefix(locale: str) -> str:
    """What stands before a page's path: Hebrew pages have no prefix in our links."""
    return "" if locale == DEFAULT_LANGUAGE else f"/{locale}"


def language_site_url(locale: str) -> str:
    """The site in this language, with no slash at its end."""
    return settings.frontend_url.rstrip("/") + language_prefix(locale)
