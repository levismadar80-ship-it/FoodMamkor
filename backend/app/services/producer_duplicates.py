"""
Module:   producer_duplicates
Purpose:  Tell the admin producers list, per row, whether ANOTHER business in
          any status shares its name or its phone, so «כפילות?» sees a draft's
          self-registered twin even when the list is filtered to drafts.
Touches:  reads `producers` (id, name, phone) in ONE query; writes nothing.
Does NOT: block, merge or hide anything (a signal only, as MEH-1421 set it),
          and does not compare city (the table still does that over the loaded
          rows, use-admin-producers.js). Not for matching a WhatsApp sender:
          that is app/utils/phone.py, mobile-only on purpose.
Related:  app/routers/admin.py list_producers (the only caller);
          app/schemas/producer_out.py ProducerAdminOut.dup_name / dup_phone;
          app/routers/producer_name_requests.py (names_are_close).
History:  MEH-3408 (creation). MEH-3865: name_key is the shared
          business_name_key (quote marks / invisible characters dropped).
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy.orm import Session

from app.market import MARKET
from app.models import Producer
from app.services.business_name_key import name_key as business_name_key
from app.utils.phone import split_number

_NON_DIGIT = re.compile(r"\D")
_NOT_WORD = re.compile(r"[^\w]+")
# An Israeli number has 8 (landline) or 9 (mobile) digits after the trunk 0.
# Anything shorter is a typo or a fragment, and two fragments must not match.
_MIN_NATIONAL_DIGITS = 8
# Two names that differ in a letter or two: «לחם הכפר» and «לחמי הכפר».
_CLOSE_SPELLING = 0.9
_FINAL_LETTERS = str.maketrans("םןץףך", "מנצפכ")


def name_key(name: str | None) -> str | None:
    """The shared business-name key; None when empty (two blanks never match).

    MEH-3865: the same key as the registration name check (quote marks and
    invisible characters dropped), so «ג׳חנון» and «ג'חנון» are one name here
    too. It was strip().lower() before, and missed that pair.
    """
    key = business_name_key((name or ""))
    return key or None


def _spelling(a: list[str], b: list[str]) -> float:
    one, other = ("".join(w).translate(_FINAL_LETTERS) for w in (a, b))
    return SequenceMatcher(None, one, other).ratio()


def names_are_close(one: str | None, other: str | None) -> bool:
    """The same name, one name's whole words inside the other («לחם הכפר» and
    «לחם הכפר חיפה»), or nearly the same spelling. Wide on purpose: a match
    makes a person look, it refuses nothing."""
    a, b = (_NOT_WORD.sub(" ", name_key(n) or "").split() for n in (one, other))
    if not a or not b:
        return False
    short, long_ = sorted((a, b), key=len)
    n = len(short)
    if any(long_[i : i + n] == short for i in range(len(long_) - n + 1)):
        return True
    return _spelling(a, b) >= _CLOSE_SPELLING


def phone_key(phone: str | None) -> str | None:
    """The national digits of an Israeli number, in any notation, or None.

    "050-123-4567", "0501234567", "+972501234567", "00972501234567" and "972 50 123 4567" all
    give "501234567"; "04-8123456" and "+972 4 812 3456" both give "48123456".
    """
    # MEH-4449: libphonenumber reads the notation (app/utils/phone.py); a
    # number of the market keeps its national digits, a foreign one its
    # calling code too, as before. Unparseable input falls back to the digits.
    parts = split_number(phone)
    if parts is None:
        digits = _NON_DIGIT.sub("", phone or "").lstrip("0")
    elif parts[0] == MARKET.phone_country_code:
        digits = parts[1]
    else:
        digits = parts[0] + parts[1]
    return digits if len(digits) >= _MIN_NATIONAL_DIGITS else None


def attach_duplicate_signals(db: Session, producers: Iterable[Any]) -> None:
    """Set `dup_name` / `dup_phone` on each row, counted over the whole table.

    One SELECT of three columns, whatever the number of rows, so the
    list's query count stays flat (tests/test_meh2541_admin_producers_query_count.py).
    A row's own value is in the counts once, so "shared" means a count above 1.
    """
    rows = db.query(Producer.name, Producer.phone).all()
    names = Counter(k for k in (name_key(n) for n, _ in rows) if k)
    phones = Counter(k for k in (phone_key(p) for _, p in rows) if k)
    for p in producers:
        n = name_key(p.name)
        ph = phone_key(p.phone)
        p.dup_name = bool(n and names[n] > 1)
        p.dup_phone = bool(ph and phones[ph] > 1)
