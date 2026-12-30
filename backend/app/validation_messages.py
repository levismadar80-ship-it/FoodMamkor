"""
Module:   validation_messages
Purpose:  Give every 422 the site shows a Hebrew sentence. Pydantic's own
          checks (a field too long, a missing field, a word where a number
          goes) answer in English, and the site printed that English as is
          (frontend lib/errors.js `detailToMessage` joins the `msg` of each
          error). Here each such error gets the Hebrew sentence for its
          `type`; `type`, `loc` and `ctx` stay, so a client that reads them
          keeps working.
Touches:  nothing — a pure function over `RequestValidationError.errors()`.
          `not_in_list` / `invalid_value` are the same sentences for our own
          validators: the person reads the sentence, and what only a client
          needs (allowed values, a reason) goes to `ctx`, never into the text
          (MEH-1943). `client_hint` reads it back for the MCP tools.
Does NOT: rewrite a message a validator already wrote in Hebrew (the custom
          `ValueError`s in app/schemas), or touch any other status code.
Related:  app/problem_details.py `validation_error` (the one caller) ·
          frontend/lib/errors.js `detailToMessage` (the reader).
History:  MEH-4443 item 7. Wording approved word for word by Sapir, 16/12/2026.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable, Mapping, Sequence
from typing import Any

from pydantic_core import PydanticCustomError

from app.api_errors import api_error_detail

_HEBREW = re.compile("[֐-׿]")

TOO_LONG = "אפשר עד {n} תווים"
TOO_SHORT = "צריך לפחות {n} תווים"
MISSING = "חסר שדה חובה"
NOT_A_NUMBER = "צריך לכתוב מספר"
AT_LEAST = "המספר צריך להיות {n} או יותר"
AT_MOST = "המספר צריך להיות עד {n}"
TOO_MANY_ITEMS = "אפשר עד {n} פריטים"
NOT_IN_LIST = "הערך שנבחר לא ברשימה"
NUL_IN_TEXT = "יש בטקסט תו שאי אפשר לשמור. צריך להקליד אותו מחדש."
BAD_EMAIL = "כתובת המייל לא תקינה"
BAD_LINK = "הקישור לא תקין"
BAD_DATE = "התאריך לא תקין"
# Approved word for word by Sapir, 27/12/2026 (MEH-4467).
INSTAGRAM_DETAIL = api_error_detail(
    "invalid_instagram",
    "שם המשתמש באינסטגרם לא תקין. לדוגמה: {example}",
    example="your_business",
)
OTHER = "אחד הפרטים לא תקין"

_NUMBER_TYPES = frozenset(
    {
        "int_parsing",
        "int_type",
        "int_from_float",
        "float_parsing",
        "float_type",
        "decimal_parsing",
        "decimal_type",
        "finite_number",
    }
)
_LIST_TYPES = frozenset({"literal_error", "enum"})
_LINK_TYPES = frozenset(
    {"url_parsing", "url_scheme", "url_type", "url_syntax_violation"}
)
_DATE_TYPES = frozenset(
    {
        "date_parsing",
        "date_type",
        "date_from_datetime_parsing",
        "date_from_datetime_inexact",
        "datetime_parsing",
        "datetime_type",
        "datetime_from_date_parsing",
        "time_parsing",
        "time_type",
    }
)


def _ctx_bound(ctx: Mapping[str, Any], key: str, step: int) -> object | None:
    """The limit to name, as the person would say it.

    `ge`/`le` are said as they are. A strict `gt`/`lt` on a whole number is
    said as the next whole number inside it (gt=0 → «1 או יותר»); a strict
    bound on a fraction has no such number, so the caller falls back.
    """
    if key in ("ge", "le"):
        return ctx.get(key)
    value = ctx.get(key)
    if isinstance(value, int) and not isinstance(value, bool):
        return value + step
    return None


def _says_limit(
    template: str, key: str, step: int
) -> Callable[[Mapping[str, Any]], str]:
    def render(ctx: Mapping[str, Any]) -> str:
        n = _ctx_bound(ctx, key, step)
        return OTHER if n is None else template.format(n=n)

    return render


def _says_fixed(sentence: str) -> Callable[[Mapping[str, Any]], str]:
    return lambda _ctx: sentence


_BY_TYPE: dict[str, Callable[[Mapping[str, Any]], str]] = {
    "string_too_long": lambda ctx: TOO_LONG.format(n=ctx.get("max_length")),
    "string_too_short": lambda ctx: TOO_SHORT.format(n=ctx.get("min_length")),
    "too_long": lambda ctx: TOO_MANY_ITEMS.format(n=ctx.get("max_length")),
    "missing": _says_fixed(MISSING),
    "greater_than_equal": _says_limit(AT_LEAST, "ge", 1),
    "greater_than": _says_limit(AT_LEAST, "gt", 1),
    "less_than_equal": _says_limit(AT_MOST, "le", -1),
    "less_than": _says_limit(AT_MOST, "lt", -1),
    **dict.fromkeys(_NUMBER_TYPES, _says_fixed(NOT_A_NUMBER)),
    **dict.fromkeys(_LIST_TYPES, _says_fixed(NOT_IN_LIST)),
    **dict.fromkeys(_LINK_TYPES, _says_fixed(BAD_LINK)),
    **dict.fromkeys(_DATE_TYPES, _says_fixed(BAD_DATE)),
}


def hebrew_message(error: Mapping[str, Any]) -> str:
    """The Hebrew sentence for one Pydantic error."""
    msg = str(error.get("msg", ""))
    if _HEBREW.search(msg):
        return msg  # a validator of ours already wrote it in Hebrew
    kind = str(error.get("type", ""))
    if kind in _BY_TYPE:
        return _BY_TYPE[kind](error.get("ctx") or {})
    if kind == "value_error" and "email" in msg.lower():
        return BAD_EMAIL
    return OTHER


def not_in_list(allowed: Iterable[str]) -> PydanticCustomError:
    """For a validator: a value outside a fixed list of internal keys."""
    return PydanticCustomError("not_in_list", NOT_IN_LIST, {"allowed": sorted(allowed)})


def invalid_value(reason: str) -> PydanticCustomError:
    """For a validator: a request the site's own forms never send (a null
    flag, a list where an object goes). `reason` is English, for the client."""
    return PydanticCustomError("invalid_value", OTHER, {"reason": reason})


def invalid_instagram() -> PydanticCustomError:
    """For a validator: text that cannot be an Instagram username. A visitor
    reads it too (/recommend), so it carries the code of `error.api.<code>`."""
    return PydanticCustomError("invalid_instagram", "{message}", dict(INSTAGRAM_DETAIL))


def coded(detail: Mapping[str, Any]) -> PydanticCustomError:
    """For a validator whose sentence a buyer reads: an `api_error_detail`. The
    site shows `error.api.<code>` in the page's language; `msg` stays Hebrew."""
    return PydanticCustomError("coded", "{message}", dict(detail))


def client_hint(error: Mapping[str, Any]) -> str:
    """` (allowed: a, b)` / ` (reason)` from the two errors above, else ""."""
    ctx = error.get("ctx") or {}
    if error.get("type") == "not_in_list":
        return f" (allowed: {', '.join(ctx['allowed'])})"
    if error.get("type") == "invalid_value":
        return f" ({ctx['reason']})"
    return ""


def in_hebrew(errors: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Each error with its `msg` in Hebrew. Without `input` (MEH-4891): it sent
    the whole form back, a password included, and an infinite number in it
    cannot be written as JSON, so the answer was a 500."""
    return [
        {
            **{k: v for k, v in error.items() if k != "input"},
            "msg": hebrew_message(error),
        }
        for error in errors
    ]
