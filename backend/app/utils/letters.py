"""
Module:   letters
Purpose:  Count the letters of a name or a note, in any script. «Наташа» and
          «ليلى» are names; "12345", "???" and a run of tatweel are not.
Does NOT: trim or clean the text, or decide how many letters are enough.
Related:  app/schemas/schemas.py `_LETTER_REGEX` (free text of a business page:
          Hebrew, Latin and Arabic only, by ruling MEH-2236) ·
          frontend/lib/manual-free-lines.js (the same count in the browser).
History:  MEH-4467 (creation, 26/12/2026) — a buyer who wrote her name in
          Russian read «צריך למלא שם».
"""

from __future__ import annotations

import unicodedata

# Not Lm: it holds tatweel and other signs that only look like letters.
_LETTER_CATEGORIES = frozenset({"Lu", "Ll", "Lt", "Lo"})


def is_letter(char: str) -> bool:
    return unicodedata.category(char) in _LETTER_CATEGORIES


def count_letters(text: str) -> int:
    return sum(map(is_letter, text))
