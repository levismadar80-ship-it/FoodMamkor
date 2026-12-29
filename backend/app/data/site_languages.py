# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   site_languages
Purpose:  The one list of the languages an email to a buyer can be written in,
          with what the email frame needs to know about each: its direction,
          how the site's name and its team are written, and which file holds
          the texts.
Touches:  nothing.
Does NOT: hold the texts themselves (services/product_order_copy*.py,
          auth_email_copy*.py, notice_copy*.py and booking_copy*.py) or the
          pages' texts (frontend/messages/). Does NOT decide which language a
          person reads: services/buyer_language.py does.

To add a language: write its four texts files (every name of product_order_copy_en,
auth_email_copy_en, notice_copy_en and booking_copy_en), add ONE entry here, and
test_english_order_emails.py, test_english_account_emails.py,
test_english_notices.py and test_english_group_buys.py check the new files as
they do the English ones. No migration, and no change where emails are sent.
The site's own pages in it are a separate step: frontend/i18n/routing.js.
With a third language, dates, day names and plural forms move to Babel (the
BSD-licensed library; Sapir, 27/12/2026). Hebrew and English do not need it.

Related:  app/services/email_layout.py, email_branding.py, buyer_language.py
History:  MEH-4467 (creation; Sapir 27/12/2026: «אם גם יהיה עוד שפות»)
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class SiteLanguage:
    rtl: bool
    brand: str
    team: str  # the sign-off under every email
    texts: str  # the file of the texts about an order, in app/services
    account_texts: str  # the file of the texts about her account
    notice_texts: str  # the file of the texts she did not ask for at that moment
    booking_texts: str  # the file of the texts about a group buy, a bag or a sign-up
    # How the texts write a sum and a weight, so that the frame draws them as
    # the rows of a card (email_layout).
    total: str
    about: str
    units: tuple[str, ...]
    # The words of a link whose sentence says nothing about it: a button, and
    # an address inside a sentence.
    open_label: str
    link_label: str


DEFAULT_LANGUAGE = "he"

LANGUAGES: dict[str, SiteLanguage] = {
    "he": SiteLanguage(
        rtl=True,
        brand="מהמקור",
        team="צוות מהמקור",
        texts="product_order_copy",
        account_texts="auth_email_copy",
        notice_texts="notice_copy",
        booking_texts="booking_copy",
        total="לתשלום",
        about="כ-",
        units=("ק״ג", "גרם"),
        open_label="לפתיחה",
        link_label="לקישור",
    ),
    "en": SiteLanguage(
        rtl=False,
        brand="Mehamakor",
        team="The Mehamakor team",
        texts="product_order_copy_en",
        account_texts="auth_email_copy_en",
        notice_texts="notice_copy_en",
        booking_texts="booking_copy_en",
        total="To pay",
        about="about ",
        units=("kg", "g"),
        open_label="Open",
        link_label="Open link",
    ),
}
