# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3333 PR)
"""
Module:   admin_producer_locations
Purpose:  Admin CRUD for one business's locations (branch / pickup /
          market_stand) under /admin/producers/{producer_id}/locations, so an
          admin who builds a page on the owner's behalf can add pickup points
          that show as map pins and in the pickup filter.
Touches:  producer_locations, producers.city (through the primary-row sync).
Does NOT: Hold the rules. What a valid location is, and what a save, an edit
          or a delete does, is routers/producer_me_locations.py add_location /
          edit_location / remove_location, so the owner and the admin can
          never disagree. Does not fire the "sensitive edit" admin ping — the
          actor IS the admin.
Related:  routers/producer_me_locations.py (the owner's CRUD).
History:  MEH-3333 (creation); MEH-4423 (the last market stand guard).
"""

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.models import ProducerLocation, User
from app.rate_limit import limiter

# REUSES: backend/app/routers/producer_me_locations.py — the owner's own
# writes, called rather than copied (one owner of each rule).
from app.routers.producer_me_locations import (
    add_location,
    edit_location,
    locations_of,
    remove_location,
)
from app.schemas.schemas import (
    ProducerLocationCreate,
    ProducerLocationOwnerOut,
    ProducerLocationUpdate,
)
from app.services.producer_queries import get_producer_or_404
from app.api_errors import api_error_detail

router = APIRouter(prefix="/admin/producers", tags=["admin-producer-locations"])


def _get_location_of(
    db: Session, producer_id: UUID, location_id: UUID
) -> ProducerLocation:
    # MEH-3333 IDOR: the location must belong to the business in the PATH. A
    # location of another business answers 404 — the pair (producer, location)
    # does not exist — so a mistyped id can never edit the wrong business.
    loc = (
        db.query(ProducerLocation)
        .filter(
            ProducerLocation.id == location_id,
            ProducerLocation.producer_id == producer_id,
        )
        .first()
    )
    if loc is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("location_not_found", "מיקום לא נמצא"),
        )
    return loc


@router.get("/{producer_id}/locations", response_model=list[ProducerLocationOwnerOut])
def admin_list_locations(
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ProducerLocation]:
    get_producer_or_404(db, producer_id)
    return locations_of(db, producer_id)


@router.post(
    "/{producer_id}/locations",
    response_model=ProducerLocationOwnerOut,
    status_code=201,
)
@limiter.limit("120/hour")
def admin_create_location(  # noqa: PLR0913 — as admin_update_location
    request: Request,
    producer_id: UUID,
    data: ProducerLocationCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerLocation:
    get_producer_or_404(db, producer_id)
    return add_location(db, producer_id, data, background_tasks)


@router.put(
    "/{producer_id}/locations/{location_id}",
    response_model=ProducerLocationOwnerOut,
)
@limiter.limit("120/hour")
def admin_update_location(  # noqa: PLR0913 — all args are FastAPI-injected (slowapi request, two path ids, body, background tasks, auth dep, db dep)
    # REUSES: backend/app/routers/producer_me_locations.py:440 — same waiver, same reason.
    request: Request,
    producer_id: UUID,
    location_id: UUID,
    data: ProducerLocationUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerLocation:
    loc = _get_location_of(db, producer_id, location_id)
    return edit_location(db, loc, data, background_tasks)


@router.delete("/{producer_id}/locations/{location_id}", status_code=204)
@limiter.limit("120/hour")
def admin_delete_location(
    request: Request,
    producer_id: UUID,
    location_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    remove_location(db, _get_location_of(db, producer_id, location_id))
