# guard-ok: new module; backend/pyproject.toml [tool.mypy].files is edit-denied for CC. mypy on it alone is clean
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
from typing import Any, TypeVar, get_args
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import Producer
from app.schemas.seen import SeenMixin
from app.services.experience_sessions import _started
from app.services.producer_me_writes import _lock_producer_updates
from app.utils.clock import israel_today

T = TypeVar("T", bound=SeenMixin)

# Fields that only make sense together: one half from each editor is a record
# neither of them wrote.
# MEH-4821: the site's use-seen.js reads these two from lib/server-lists.js.
DELIVERY_LINKED = (
    "offers_delivery",
    "delivery_nationwide",
    "delivery_area_cities",
    "delivery_areas",
    "delivery_zones",
    "delivery_excluded_cities",
)
BUSINESS_UNORDERED = (
    "category_ids",
    "delivery_area_cities",
    "delivery_areas",
    "delivery_excluded_cities",
)
BUSINESS_LINKED: tuple[tuple[str, ...], ...] = (
    ("lat", "lng"),
    ("secondary_phone", "secondary_phone_label"),
    ("availability_state", "vacation_until"),
    DELIVERY_LINKED,
    ("delivery_days_min", "delivery_days_max"),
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
    ("contains_alcohol", "alcohol_strong"),
)
# Each group is also checked as a whole by its input model: half from each
# editor could be a record the model refuses.
ORDER_SETTINGS_LINKED = (
    ("auto_confirm", "auto_confirm_slot_cap"),
    ("enabled", "business_id_number"),
    (
        "shipping_enabled",
        "shipping_fee_agorot",
        "shipping_free_above_agorot",
        "shipping_transit_days",
    ),
)
OPTION_GROUP_LINKED = (("min_select", "max_select", "max_per_option", "options"),)
FAQ_LINKED = (("question", "answer"),)
RESCUE_ROUTINE_LINKED = (
    ("weekdays", "pickup_start", "pickup_end", "qty", "day_hours"),
    ("price_agorot", "value_min_agorot", "value_max_agorot"),
)
LOCATION_LINKED = (
    ("city", "address", "lat", "lng", "location_precision"),
    ("order_cutoff_day", "order_cutoff_time"),
)

# Computed beside a stored value in the read shape, never edited: a sign-up
# that lands while the form is open is not somebody else's edit.
_DERIVED = frozenset({"spots_left", "registered"})
_WHOLE_MINUTE = re.compile(r"(\d\d:\d\d):00")


def _is_decimal(text: str) -> bool:
    """«12.50» or «-3.0». Not a regular expression: CodeQL flags `\\d+\\.\\d+` on
    text a user sends (py/polynomial-redos)."""
    whole, dot, fraction = text.removeprefix("-").partition(".")
    return bool(dot) and whole.isdecimal() and fraction.isdecimal()


def _plain_value(value: Any) -> Any:  # noqa: C901, PLR0911 — one line per JSON/Python type
    """One comparable form for a value read from the API, echoed by a form or
    parsed by pydantic. Blank, null, false and an empty list are the same
    «nothing»: the forms send either one for a field nobody filled in."""
    if isinstance(value, Enum):
        value = value.value
    if isinstance(value, BaseModel):  # a parsed list item, e.g. a workshop date
        value = value.model_dump(mode="json")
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
        if _is_decimal(text):  # a Decimal column is a string in JSON
            return Decimal(text).normalize()
        minute = _WHOLE_MINUTE.fullmatch(text)
        return (minute.group(1) if minute else text) or None
    if isinstance(value, Mapping):
        return {
            k: n
            for k, v in value.items()
            if k not in _DERIVED and (n := _plain_value(v)) is not None
        } or None
    if isinstance(value, (list, tuple)):
        return [_plain_value(v) for v in value]
    return value


def rows_of(value: Any) -> list[dict[str, Any]]:
    """The rows of a list a caller echoed back; anything else is not a row."""
    return [r for r in value if isinstance(r, dict)] if isinstance(value, list) else []


def _row_model(annotation: Any) -> type[BaseModel] | None:
    """The input model of a field that holds rows (or one row), if it does."""
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return annotation
    for arg in get_args(annotation):
        if (found := _row_model(arg)) is not None:
            return found
    return None


def _as_sent(value: Any, model: type[BaseModel]) -> Any:
    """A stored row with only what the form can send: the read shape adds ids,
    the zone a city belongs to and the like."""
    if isinstance(value, (list, tuple)):
        return [_as_sent(v, model) for v in value]
    if isinstance(value, BaseModel):
        value = value.model_dump(mode="json")
    if not isinstance(value, Mapping):
        return value
    row = {k: v for k, v in value.items() if k in model.model_fields}
    if "delivery_day" in row:  # the first of delivery_days, kept for old readers
        day = row.pop("delivery_day")
        row["delivery_days"] = row.get("delivery_days") or ([day] if day else None)
    if isinstance(row.get("cities"), list):  # read back in the rows' order
        row["cities"] = sorted(row["cities"], key=str)
    row.pop("previous_name", None)  # travels only beside a changed name
    return row


def _same(a: Any, b: Any, *, unordered: bool) -> bool:
    a, b = _plain_value(a), _plain_value(b)
    if unordered and isinstance(a, list) and isinstance(b, list):
        return sorted(a, key=repr) == sorted(b, key=repr)
    return bool(a == b)


def _ahead(value: Any) -> Any:
    """A workshop's dates without the ones that have started. The GET stops
    listing a date once it starts, and time passing is nobody's edit."""
    dates = _plain_value(value)
    if not isinstance(dates, list):
        return dates
    left = []
    for one in dates:
        try:
            gone = _started(
                (date.fromisoformat(one["date"]), time.fromisoformat(one["time"]))
            )
        except (KeyError, TypeError, ValueError):  # not a date: compare as sent
            gone = False
        if not gone:
            left.append(one)
    return left


def _special_dates(value: Any) -> Any:
    """Special hours without what changes by itself: a date that passed (the
    readers skip it), and the ranges of a date marked «as usual», which follow
    the weekly hours (holiday_hours.refresh_as_usual)."""
    if not isinstance(value, Mapping):
        return value
    today = israel_today().isoformat()
    left: dict[str, Any] = {}
    for day, entry in value.items():
        if day < today:
            continue
        if isinstance(entry, Mapping) and entry.get("as_usual") is True:
            entry = {k: v for k, v in entry.items() if k != "ranges"}
        # An empty list is «closed», not «nothing»: keep the two apart.
        elif isinstance(entry, Mapping) and entry.get("ranges") == []:
            entry = {**entry, "ranges": "closed"}
        left[day] = entry
    return left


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


def _who_changed(
    data: SeenMixin, current: Mapping[str, Any], unordered: Collection[str]
) -> tuple[set[str], set[str], set[str]]:
    """Fields changed since the form was opened, fields this form changed, and
    fields where both ended on the same value."""
    theirs: set[str] = set()
    mine: set[str] = set()
    settled: set[str] = set()
    seen = data.seen or {}
    for field in set(seen) & data.model_fields_set & set(current):
        any_order = field in unordered
        was, now, new = seen[field], current[field], getattr(data, field)
        if field == "sessions":
            was, now, new = _ahead(was), _ahead(now), _ahead(new)
        if field == "special_hours":
            was, now, new = (_special_dates(v) for v in (was, now, new))
        if (row := _row_model(type(data).model_fields[field].annotation)) is not None:
            was, now, new = (_as_sent(v, row) for v in (was, now, new))
        if not _same(now, was, unordered=any_order):
            theirs.add(field)
        if not _same(new, was, unordered=any_order):
            mine.add(field)
        if _same(new, now, unordered=any_order):
            settled.add(field)
    return theirs, mine, settled


def edit_conflict_error() -> HTTPException:
    return HTTPException(
        status_code=409,
        detail=api_error_detail(
            "edit_conflict",
            "אחד הפרטים עודכן בינתיים מחלון או ממכשיר אחר, ולכן השינויים שלכם לא נשמרו. "
            "רענון העמוד ימחק את מה שכתבתם, אז כדאי להעתיק קודם, לרענן ולהזין שוב.",
        ),
    )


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
    theirs, mine, settled = _who_changed(data, current, unordered)
    theirs_only = theirs - mine
    clash = (theirs & mine) - settled
    for group in linked:
        members = set(group)
        if (theirs - settled) & members and (mine - settled) & members:
            clash |= (theirs | mine) & members
    if clash:
        raise edit_conflict_error()
    if not theirs_only:
        return data
    keep = data.model_fields_set - theirs_only
    left_out = {f: type(data).model_fields[f].get_default() for f in theirs_only}
    kept = data.model_copy(update=left_out)
    kept.__pydantic_fields_set__ = keep
    return kept


def merge_whole(
    data: T,
    current: Mapping[str, Any],
    *,
    linked: Iterable[Collection[str]] = (),
) -> T:
    """`merge_with_newer` for a writer that stores every field it is given
    (no «left out» in its payload): what somebody else changed is filled in."""
    kept = merge_with_newer(data, current, linked=linked)
    dropped = data.model_fields_set - kept.model_fields_set
    return kept.model_copy(update={f: current[f] for f in dropped})


def refuse_stale(
    sent: Mapping[str, Any], seen: Any, current: Mapping[str, Any]
) -> None:
    """For a body that is a plain key/value map holding only changed keys: 409
    when a key moved since it was read, unless it moved to the same value."""
    if not isinstance(seen, Mapping):
        return
    for key in set(sent) & set(seen) & set(current):
        now = current[key]
        if not _same(now, seen[key], unordered=False) and not _same(
            now, sent[key], unordered=False
        ):
            raise edit_conflict_error()


def merge_row_edit(  # noqa: PLR0913 — the row, its two shapes and how to read it
    db: Session,
    row: Any,
    data: T,
    out: type[BaseModel],
    *,
    linked: Iterable[Collection[str]] = (),
    unordered: Collection[str] = (),
    read: Callable[[Any], Any] = lambda row: row,
) -> T:
    """Lock `row`, then merge: the values compared are the ones this save
    replaces. `read` builds what the GET answers with when that is not the row."""
    if not data.seen:
        return data
    db.refresh(row, with_for_update={"of": type(row)})  # not its joined lists
    return merge_with_newer(
        data, current_values(read(row), out, data), linked=linked, unordered=unordered
    )


def merge_business_edit(
    db: Session, producer: Producer, data: T, out: type[BaseModel]
) -> T:
    """A business page's save, owner or admin, under the one key both take
    (producer_me_writes._lock_producer_updates; the row itself stays free for
    sign-ups and orders). `category_ids` is written by id and read back as
    `categories`, `delivery_area_cities` is read back as `delivery_areas`, and
    the order of a selection means nothing."""
    if not data.seen:
        return data
    _lock_producer_updates(db, producer.id)  # type: ignore[arg-type]
    db.refresh(producer)
    current = current_values(producer, out, data)
    if "category_ids" in data.seen:
        current["category_ids"] = [c.id for c in producer.categories]
    if "delivery_area_cities" in data.seen:
        current["delivery_area_cities"] = [a.city for a in producer.delivery_areas]
    return merge_with_newer(
        data,
        current,
        linked=BUSINESS_LINKED,
        unordered=BUSINESS_UNORDERED,
    )
