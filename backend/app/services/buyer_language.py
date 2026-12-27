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
          notice_copy*.py (back in stock, a freed time, a cart, a block)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

from datetime import date
from importlib import import_module
from types import ModuleType
from typing import Annotated, Any

from fastapi import Query

from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES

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
    """The language of the site the order was sent from. NULL is Hebrew: every
    order from before the column, and one the business added."""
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


def notice_day(words: ModuleType, day: date) -> str:
    """A day in one of those emails: «יום שישי, 08.01.2027», «Friday, 08.01.2027»."""
    return f"{words.DATED_DAYS[day.weekday()]}, {day:%d.%m.%Y}"


def language_prefix(locale: str) -> str:
    """What stands before a page's path: Hebrew pages have no prefix in our links."""
    return "" if locale == DEFAULT_LANGUAGE else f"/{locale}"


def language_site_url(locale: str) -> str:
    """The site in this language, with no slash at its end."""
    return settings.frontend_url.rstrip("/") + language_prefix(locale)
