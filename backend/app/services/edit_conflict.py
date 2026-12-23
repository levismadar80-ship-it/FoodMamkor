"""
Module:   edit_conflict
Purpose:  Two people (or two tabs) edit the same record. The form sends the
          values it was opened with (`seen`); per field, the save keeps what
          the other one wrote when this form left the field alone, and answers
          409 when both changed the same field.
          The current values are read in the shape the form's GET answers
          with, so `seen` (echoed from that GET) compares like with like.
Does NOT: write or commit: the caller saves what comes back.
Related:  schemas/seen.py (SeenMixin) · frontend/lib/use-seen.js.
History:  MEH-3625. The same idea as Shopify's `compareDigest` (content, not a
          version column) and Google AIP-134's field mask; no schema change.
"""

import re
from collections.abc import Callable, Collection, Iterable, Mapping
from datetime import date, time
from decimal import Decimal
from enum import Enum
from typing import Any, TypeVar
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import Producer
from app.schemas.seen import SeenMixin
from app.services.producer_me_writes import _lock_producer_updates

T = TypeVar("T", bound=SeenMixin)

# Fields that only make sense together: one half from each editor is a record
# neither of them wrote.
BUSINESS_LINKED = (
    ("lat", "lng"),
    ("secondary_phone", "secondary_phone_label"),
    ("availability_state", "vacation_until"),
)
EVENT_LINKED = (
    ("event_date", "event_time", "end_time"),
    ("price", "price_on_request"),
    ("registration_method", "registration_url", "max_participants"),
    ("location", "city", "lat", "lng"),
)
EXPERIENCE_LINKED = (
    (
        "event_date",
        "event_time",
        "is_recurring",
        "by_arrangement",
        "recurring_schedule",
        "sessions",
        "course_meetings",
    ),
    ("price_per_person", "price_on_request"),
    ("min_participants", "max_participants"),
    ("registration_method", "registration_url"),
    ("location_type", "city", "address", "lat", "lng"),
)
PRODUCT_LINKED = (
    ("price_min", "price_max", "price_unit"),
    ("packaging_supervisor", "packaging_stamp_url"),
    ("allergens", "may_contain", "no_allergens", "gluten_detail", "nuts_detail"),
)
LOCATION_LINKED = (
    ("city", "address", "lat", "lng", "location_precision"),
    ("order_cutoff_day", "order_cutoff_time"),
)

# Computed beside a stored value in the read shape, never edited: a sign-up
# that lands while the form is open is not somebody else's edit.
_DERIVED = frozenset({"spots_left", "registered"})
_DECIMAL = re.compile(r"-?\d+\.\d+")
_WHOLE_MINUTE = re.compile(r"(\d\d:\d\d):00")


def _norm(value: Any) -> Any:  # noqa: PLR0911 — one line per JSON/Python type
    """One comparable form for a value read from the API, echoed by a form or
    parsed by pydantic. Blank, null, false and an empty list are the same
    «nothing»: the forms send either one for a field nobody filled in."""
    if isinstance(value, Enum):
        value = value.value
    if value is None or value is False or value == "" or value == [] or value == {}:
        return None
    if value is True:
        return True
    if isinstance(value, (int, float, Decimal)):
        return Decimal(str(value)).normalize()
    if isinstance(value, (UUID, date, time)):
        value = str(value) if isinstance(value, UUID) else value.isoformat()
    if isinstance(value, str):
        text = value.strip()
        if _DECIMAL.fullmatch(text):  # a Decimal column is a string in JSON
            return Decimal(text).normalize()
        minute = _WHOLE_MINUTE.fullmatch(text)
        return (minute.group(1) if minute else text) or None
    if isinstance(value, Mapping):
        return {
            k: n
            for k, v in value.items()
            if k not in _DERIVED and (n := _norm(v)) is not None
        } or None
    if isinstance(value, (list, tuple)):
        return [_norm(v) for v in value]
    return value


def _same(a: Any, b: Any, *, unordered: bool) -> bool:
    a, b = _norm(a), _norm(b)
    if unordered and isinstance(a, list) and isinstance(b, list):
        return sorted(a, key=repr) == sorted(b, key=repr)
    return bool(a == b)


def current_values(row: Any, out: type[BaseModel], data: SeenMixin) -> dict[str, Any]:
    """The compared fields of `row` as `out` (the GET's response shape) sends
    them. `row` may already be an `out`, or the dict it is built from."""
    if not data.seen:
        return {}
    wanted = set(data.seen) & data.model_fields_set & set(out.model_fields)
    if not wanted:
        return {}
    model = (
        row
        if isinstance(row, out)
        else out.model_validate(row, from_attributes=not isinstance(row, dict))
    )
    return model.model_dump(mode="json", include=wanted)


def merge_with_newer(
    data: T,
    current: Mapping[str, Any],
    *,
    linked: Iterable[Collection[str]] = (),
    unordered: Collection[str] = (),
) -> T:
    """`data` without the fields somebody else changed and this form did not.
    409 when both changed one field, or one of a `linked` group (a sign-up
    method and its link): half of each would be a record nobody asked for."""
    if not data.seen:
        return data
    theirs: set[str] = set()  # changed since this form was opened
    mine: set[str] = set()  # changed by this form
    settled: set[str] = set()  # both ended on the same value
    for field in set(data.seen) & data.model_fields_set & set(current):
        any_order = field in unordered
        was, now, new = data.seen[field], current[field], getattr(data, field)
        if not _same(now, was, unordered=any_order):
            theirs.add(field)
        if not _same(new, was, unordered=any_order):
            mine.add(field)
        if _same(new, now, unordered=any_order):
            settled.add(field)
    theirs_only = theirs - mine
    clash = (theirs & mine) - settled
    for group in linked:
        members = set(group)
        if (theirs - settled) & members and (mine - settled) & members:
            clash |= (theirs | mine) & members
    if clash:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "edit_conflict",
                "אחד הפרטים עודכן בינתיים מחלון או ממכשיר אחר, ולכן השינויים שלכם לא נשמרו. "
                "רענון העמוד ימחק את מה שכתבתם, אז כדאי להעתיק קודם, לרענן ולהזין שוב.",
            ),
        )
    if not theirs_only:
        return data
    keep = data.model_fields_set - theirs_only
    return type(data).model_construct(
        _fields_set=keep, **{f: getattr(data, f) for f in keep}
    )


def merge_row_edit(  # noqa: PLR0913 — the row, its two shapes and how to read it
    db: Session,
    row: Any,
    data: T,
    out: type[BaseModel],
    *,
    linked: Iterable[Collection[str]],
    read: Callable[[Any], Any] = lambda row: row,
) -> T:
    """Lock `row`, then merge: the values compared are the ones this save
    replaces. `read` builds what the GET answers with when that is not the row."""
    if not data.seen:
        return data
    db.refresh(row, with_for_update=True)
    return merge_with_newer(data, current_values(read(row), out, data), linked=linked)


def merge_business_edit(
    db: Session, producer: Producer, data: T, out: type[BaseModel]
) -> T:
    """A business page's save, owner or admin, under the one key both take
    (producer_me_writes._lock_producer_updates; the row itself stays free for
    sign-ups and orders). `category_ids` is written by id and read back as
    `categories`, and the order of a selection means nothing."""
    if not data.seen:
        return data
    _lock_producer_updates(db, producer.id)  # type: ignore[arg-type]
    db.refresh(producer)
    current = current_values(producer, out, data)
    if "category_ids" in data.seen:
        current["category_ids"] = [str(c.id) for c in producer.categories]
    return merge_with_newer(
        data, current, linked=BUSINESS_LINKED, unordered=("category_ids",)
    )
