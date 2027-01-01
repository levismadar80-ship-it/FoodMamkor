# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   catalog_source_errors
Purpose:  The refusal an owner reads when her sheet or file cannot be read.
Does NOT: hold a route; routers/catalog_connections.py does.
Related:  backend/app/routers/catalog_connections.py.
History:  Moved out of routers/catalog_connections.py, unchanged, because other files use it too (MEH-4467).
"""

from fastapi import HTTPException
from app.api_errors import api_error_detail
from app.services.catalog_sources import SourceError


CATALOG_BAD_URL = api_error_detail(
    "catalog_bad_url",
    "זה לא קישור לגיליון בגוגל שיטס. את הקישור מעתיקים מהכפתור «שיתוף» בגיליון.",
)


CATALOG_NOT_PUBLIC = api_error_detail(
    "catalog_not_public",
    "אין לנו גישה לגיליון. בכפתור «שיתוף» בגיליון בוחרים «כל מי שיש לו את הקישור», ואז מנסים שוב.",
)


CATALOG_UNREACHABLE = api_error_detail(
    "catalog_unreachable",
    "לא הצלחנו לקרוא את הגיליון כרגע. אפשר לנסות שוב בעוד כמה דקות.",
)


CATALOG_TOO_BIG = api_error_detail(
    "catalog_too_big",
    "הקובץ גדול מדי. אפשר להעלות קובץ של עד 5MB.",
)


CATALOG_BAD_FILE = api_error_detail(
    "catalog_bad_file",
    "לא הצלחנו לקרוא את הקובץ. באקסל בוחרים «שמירה בשם» ואז «CSV UTF-8», ומעלים שוב.",
)


CATALOG_NO_NAME_COLUMN = api_error_detail(
    "catalog_no_name_column",
    "לא מצאנו עמודה של שם המוצר. כתבו בשורה הראשונה «שם», ואם רוצים גם «מחיר», «יחידה», «במלאי», «תיאור» ו«מק״ט».",
)


CATALOG_SHEET_TOO_BIG = api_error_detail(
    "catalog_sheet_too_big",
    "הגיליון גדול מדי. כדאי להשאיר בלשונית רק את רשימת המוצרים.",
)


_SOURCE_DETAIL = {
    "bad_url": CATALOG_BAD_URL,
    "not_public": CATALOG_NOT_PUBLIC,
    "unreachable": CATALOG_UNREACHABLE,
    "too_big": CATALOG_TOO_BIG,
    "bad_file": CATALOG_BAD_FILE,
    "no_name_column": CATALOG_NO_NAME_COLUMN,
}


# A sheet is not a file the owner saved: its size and format errors say so.
_SHEET_DETAIL = {
    **_SOURCE_DETAIL,
    "too_big": CATALOG_SHEET_TOO_BIG,
    "bad_file": CATALOG_UNREACHABLE,
}


def source_error(exc: SourceError, *, sheet: bool) -> HTTPException:
    table = _SHEET_DETAIL if sheet else _SOURCE_DETAIL
    return HTTPException(status_code=400, detail=table[exc.code])
