# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   text_marks
Purpose:  The marks one Hebrew word is typed with in several ways: a geresh
          (' ׳ ’) or gershayim (" ״ ”), and the invisible direction marks a
          pasted text carries. Whoever compares two texts folds them here, so
          «מג'דל», «מג׳דל» and «מג’דל» are one word.
Touches:  nothing (pure).
Does NOT: change a stored name; callers fold only what they compare.
Related:  app/data/cities.py (town names) · app/utils/hebrew_search.py (search)
          · app/services/business_name_key.py (drops the marks altogether) ·
          frontend/lib/town-key.js (the same fold for town names).
"""

GERESH = "׳’‘`´ʼ′"
GERSHAYIM = "״”“„″"
# Zero-width characters and direction marks, isolates included.
INVISIBLE = (
    "\u200b\u200c\u200d\u200e\u200f\u202a\u202b\u202c\u202d\u202e"
    "\u2060\u2066\u2067\u2068\u2069\ufeff"
)

_DROP_INVISIBLE = {ord(ch): None for ch in INVISIBLE}
_FOLD = {
    **_DROP_INVISIBLE,
    **{ord(ch): "'" for ch in GERESH},
    **{ord(ch): '"' for ch in GERSHAYIM},
}


def strip_invisible(text: str) -> str:
    return text.translate(_DROP_INVISIBLE)


def fold_marks(text: str) -> str:
    """Every geresh as ', every gershayim (two geresh too) as ", nothing
    invisible."""
    return text.translate(_FOLD).replace("''", '"')


# The pairs people and keyboards actually write, for a search in stored text.
_WRITTEN_PAIRS = (("'", '"'), ("׳", "״"), ("’", "”"))


def mark_forms(text: str) -> list[str]:
    """`text` in each way its marks may be stored: a stored name keeps the
    marks it was typed with, so a query looks for all of them. One form when
    the text has no mark."""
    folded = fold_marks(text)
    forms = [
        folded.replace("'", geresh).replace('"', gershayim)
        for geresh, gershayim in _WRITTEN_PAIRS
    ]
    return list(dict.fromkeys(forms))
