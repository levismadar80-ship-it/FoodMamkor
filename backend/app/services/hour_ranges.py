# guard-ok: mypy --strict reads this file through email_layout.py, which imports it and is in [tool.mypy].files
"""
Module:   hour_ranges
Purpose:  Keep «10:00–11:00» in reading order inside Hebrew text. The en dash
          has no direction of its own (Unicode bidi class ON), so between two
          numbers in a right-to-left line it turns right-to-left and the
          reader sees «11:00–10:00» (24/12/2026: every order email did).
Touches:  nothing (pure string building).
Does NOT: change the numbers or decide copy. A message that is neither an
          email nor a page (WhatsApp, push) joins its hours with plain_range()
          instead: a hyphen joins two numbers left-to-right by itself (bidi
          class ES), and no hidden mark is sent to Meta.
Related:  services/email_layout.py::frame (the one frame of every email),
          services/email.py::_deliver (the text part),
          frontend/lib/product-orders.js rangeEnds (the site's own marks)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

import re

LRM = "\u200e"
_NUMBER = r"\d+(?:[:.,]\d+)*"
# Not a piece of a longer token: a word, an id, or a day name before the dash.
# A Hebrew letter with its hyphen is a prefix, not a token: «ב-10:00–11:00».
_RANGE = re.compile(rf"(?:(?<![\w:.,–-])|(?<=[א-ת]-))({_NUMBER})–({_NUMBER})(?![\w–-])")
# `<` is refused inside a tag, so a text of many «<» is read once, not once per «<».
TAG = re.compile(r"(<[^<>]*>)")


def text_ranges_ltr(text: str) -> str:
    """Plain text: a left-to-right mark on each side of the dash."""
    return _RANGE.sub(rf"\1{LRM}–{LRM}\2", text)


def html_ranges_ltr(html: str) -> str:
    """HTML: each range in its own left-to-right span that never breaks over
    two lines. Tags (and so links and attributes) are left as they are."""
    parts = TAG.split(html)
    return "".join(
        part
        if part.startswith("<")
        else _RANGE.sub(
            r'<span dir="ltr" style="white-space:nowrap;">\1–\2</span>', part
        )
        for part in parts
    )


def plain_range(start: str, end: str) -> str:
    """«18:00-20:00» for WhatsApp and push."""
    return f"{start}-{end}"
