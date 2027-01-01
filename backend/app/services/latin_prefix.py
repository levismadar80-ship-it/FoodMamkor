# guard-ok: mypy --strict reads this file through email_layout.py, which imports it and is in [tool.mypy].files
"""
Module:   latin_prefix
Purpose:  «הסל ב-Hill Bakery», not «הסל בHill Bakery». The copy joins a Hebrew
          prefix to a name («ב{business}»), which is right for a Hebrew name
          and glues two scripts together for a Latin one.
Touches:  nothing (pure string building).
Does NOT: decide copy, or touch a tag, a link or a name in Hebrew.
Related:  services/email_layout.py::frame, services/email.py::_deliver and
          services/push.py (the places every email and push goes through),
          frontend/lib/latin-prefix.js (the same rule on the site)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

import re

from app.services.hour_ranges import TAG

# One to three prefix letters that start a word and meet a Latin letter. A
# piece of an address («/», «%», «=») is not a word.
_GLUED = re.compile(r"(?<![\w/%=.\-])([ובהלמשכ]{1,3})(?=[A-Za-z])")
# The same with the name inside a link or bold: «ל<a …>Hill Bakery</a>».
_GLUED_TAG = re.compile(
    r"(?<![\w/%=.\-])([ובהלמשכ]{1,3})(?=(?:<(?:a|b|strong)\b[^>]*>)+[A-Za-z])"
)


def hyphen_before_latin(text: str) -> str:
    """Plain text: a hyphen between the prefix and the Latin name."""
    return _GLUED.sub(r"\1-", text)


def html_hyphen_before_latin(html: str) -> str:
    """HTML: the same, with tags (and so links and attributes) left as they are."""
    joined = "".join(
        part if part.startswith("<") else hyphen_before_latin(part)
        for part in TAG.split(html)
    )
    return _GLUED_TAG.sub(r"\1-", joined)
