# guard-ok: new module; backend/pyproject.toml [tool.mypy].files is edit-denied for CC. mypy on it alone is clean
"""
Module:   same_town_label
Purpose:  Two places of one business in one town need a name to tell them
          apart. Asked by every writer of a location's town: the owner's and
          the admin's locations editors, and the admin's business form.
Does NOT: check rows that already break the rule when the town is not changed.
History:  MEH-1421, MEH-1940. Moved out of routers/producer_me_locations.py on
          25/12/2026 (MEH-4467): the admin's form changed the town past it.
"""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.data.cities import town_key
from app.models import ProducerLocation

SAME_CITY_NEEDS_LABEL_CODE = "location_same_city_needs_label"

# Transition-safety string ONLY. Any client that still reads a bare-string
# `detail` falls back to this; the rendered copy comes from messages/he.json
# keyed on the code above. Deliberately generic — it carries no label examples,
# because inventing one ("הדוכן בשוק") hands the owner a KIND name for a form
# that already has a kind selector, and duplicates the label field's own
# placeholder two centimetres away.
SAME_CITY_NEEDS_LABEL_MESSAGE = "כשיש שני מיקומים באותו יישוב יש להוסיף שם מזהה"


def _same_city_label_error_detail(
    city: str | None,
    existing_kind: str | None = None,
    existing_label: str | None = None,
    existing_count: int = 1,
) -> dict[str, object]:
    # MEH-1940: `{code, message, params}` rather than a Hebrew sentence.
    # REUSES: backend/app/auth.py:374-382 (_EMAIL_UNVERIFIED_DETAIL, MEH-1164) —
    # same shape, same reason: the client matches on a stable, locale-independent
    # `code` and renders its own copy, and `message` stays for transition safety.
    #
    # `params` describes the location she ALREADY has, so the frontend can name
    # it instead of inventing an example. NO Hebrew kind name is produced here:
    # `existing_kind` is the raw enum ("branch" / "pickup" / "market_stand") and
    # the translation lives in settings.locations.kind.* in he.json + en.json.
    return {
        "code": SAME_CITY_NEEDS_LABEL_CODE,
        "message": SAME_CITY_NEEDS_LABEL_MESSAGE,
        "params": {
            # The city the OWNER typed, not the stored row's: the compare is
            # case-insensitive, so the stored value can differ in case/spacing
            # from what she is looking at in the form.
            "city": city.strip() if city and city.strip() else None,
            "existing_kind": existing_kind,
            "existing_label": existing_label,
            "existing_count": existing_count,
        },
    }


def reject_same_city_without_label(
    db: Session,
    producer_id: UUID,
    city: str | None,
    label: str | None,
    exclude_id: UUID | None = None,
) -> None:
    # MEH-1421: a 2nd location in a city the producer already uses MUST carry a
    # label so the map tooltip + dashboard can tell the points apart. Python-side
    # compare (a producer has few locations) keeps it DB-agnostic (sqlite tests
    # + Postgres prod).
    if not city or not city.strip():
        return
    if label and label.strip():
        return
    target = town_key(city)
    rows = (
        db.query(
            ProducerLocation.id,
            ProducerLocation.city,
            ProducerLocation.kind,
            ProducerLocation.label,
        )
        .filter(ProducerLocation.producer_id == producer_id)
        .all()
    )
    # MEH-1940: collect ALL colliding rows rather than raising on the first.
    # The message describes what she already has, and "2 מיקומים" versus naming
    # a single one is a different sentence — which needs the count, so the loop
    # can no longer short-circuit. The invariant is unchanged: a non-empty list
    # blocks, exactly as the first match did.
    clashes = [
        row
        for row in rows
        if (exclude_id is None or row.id != exclude_id)
        and row.city
        and town_key(row.city) == target
    ]
    if not clashes:
        return
    first = clashes[0]
    raise HTTPException(
        status_code=422,
        detail=_same_city_label_error_detail(
            city,
            existing_kind=first.kind,
            existing_label=first.label,
            existing_count=len(clashes),
        ),
    )
