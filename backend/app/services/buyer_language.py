# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   buyer_language
Purpose:  Which language a buyer reads about her order, and the texts in it.
Touches:  nothing.
Does NOT: choose for a business or an admin: they read Hebrew whatever
          language the customer ordered in, so only a buyer's email may ask.
Related:  app/data/site_languages.py (the list), product_order_copy.py and
          product_order_copy_en.py (the texts), product_order_outbox.py,
          product_order_repeat.py, product_order_no_show_email.py
History:  MEH-4467 (creation)
"""

from __future__ import annotations

from importlib import import_module
from types import ModuleType
from typing import Any

from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES


def known_language(value: str | None) -> str | None:
    """The language the browser sent, or None: an unknown one is dropped, it
    must not cost the business an order."""
    return value if value in LANGUAGES else None


def buyer_locale(order: Any) -> str:
    """The language of the site the order was sent from. NULL is Hebrew: every
    order from before the column, and one the business added."""
    return known_language(getattr(order, "buyer_locale", None)) or DEFAULT_LANGUAGE


def words_in(locale: str) -> ModuleType:
    """The texts file of a language in LANGUAGES."""
    return import_module(f"app.services.{LANGUAGES[locale].texts}")


def buyer_words(order: Any) -> ModuleType:
    """The texts for this order's buyer."""
    return words_in(buyer_locale(order))
