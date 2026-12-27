"""
Module:   user_language
Purpose:  The users column that keeps the language of the site a person last
          used while signed in, kept out of models.py (at its 1,500-line cap).
          Mixed into User, so it is an ordinary users column.
Touches:  table users (one column and its CHECK; no table of its own).
Does NOT: decide which language an email is in (services/buyer_language.py).
Related:  models/models.py class User; migration a8d4f2c6e913;
          producer_notifications.py (the same pattern).
History:  MEH-4467 (creation).
"""

from sqlalchemy import CheckConstraint, Column, String


class UserLanguageColumn:
    __table_args__ = (
        # The shape and not the list (app/data/site_languages.py), so a new
        # language needs no migration.
        CheckConstraint("locale ~ '^[a-z]{2}$'", name="users_locale_check"),
    )

    # For the emails that come later (buyer_language.user_language). NULL reads
    # as Hebrew. Written by PUT /users/me/locale only.
    locale = Column(String(2), nullable=True)
