# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   pasted_text
Purpose:  Clean what a person typed or pasted into a search box: the invisible
          marks a copy from WhatsApp, a contact card or a Hebrew document
          carries, and spaces at the ends or doubled.
Does NOT: escape LIKE wildcards (utils/sql.escape_like), split into words
          (utils/hebrew_search.tokenize) or read a phone number (utils/phone).
Related:  backend/app/services/business_name_key.py (the key two business names
          are compared by; it also drops quote marks).
History:  MEH-4467 (creation: a phone pasted from contacts found no order, and
          an address with a space after it found no user).
"""

from __future__ import annotations

import re

# Direction marks (LRM, RLM, ALM, embeddings, isolates), zero-width characters
# and the BOM.
_INVISIBLE = re.compile(r"[\u200b-\u200f\u061c\u202a-\u202e\u2060\u2066-\u2069\ufeff]")


def drop_invisible(text: str) -> str:
    return _INVISIBLE.sub("", text)


def search_text(raw: str | None) -> str:
    """The text to search for: «\u202a054-123\u202c » → «054-123»; nothing but
    blanks → an empty string."""
    return " ".join(drop_invisible(raw or "").split())
