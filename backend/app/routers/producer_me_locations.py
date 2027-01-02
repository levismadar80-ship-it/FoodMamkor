"""
Module:    producer_me_locations
Purpose:   The owner's branches and sale points under
           /producers/me/locations: list, add, edit (which also sets the primary), delete.
Does NOT:  Call a geocoder (it only fills the city centroid when a point is
           unpinned), validate delivery areas (services/delivery_validation.py)
           or touch the profile fields (routers/producer_me.py).
Split out of producer_me.py (MEH-3266); the code is moved verbatim.
"""

from uuid import UUID
from fastapi import APIRouter, BackgroundTasks, Depends, Request
from sqlalchemy.orm import Session
from app.auth import require_producer
from app.database import get_db
from app.rate_limit import limiter
from app.models import ProducerLocation, User
import logging
from app.schemas.schemas import (
    ProducerLocationCreate,
    ProducerLocationOwnerOut,
    ProducerLocationUpdate,
)
from app.services.location_writes import (
    create_owner_location,
    delete_owner_location,
    locations_of,
    update_owner_location,
)

log = logging.getLogger(__name__)

router = APIRouter(prefix="/producers/me", tags=["producer-management"])


# ============================================================================
# MEH-1421 (MEH-1388 chunk 4a): producer_locations owner CRUD.
# Owner-scoped physical presence points (branch / pickup / market_stand),
# mirroring the products CRUD shape in producer_me.py (list/create/update/delete).
#
# IDOR: `require_producer` gates the ROLE (403 for a non-producer, auth.py:268);
# a location id that exists but belongs to ANOTHER producer raises 403 via
# `_get_owned_location` — the security.md ownership invariant. This
# INTENTIONALLY differs from the products 404-on-not-owned (producer_me.py):
# the MEH-1421 AC + IDOR test require a 403. There is NO admin override — an
# admin has role != "producer" and is 403'd by require_producer upstream, so
# admin location management is out of 4a scope (admin surface = the read-only
# dedup signal, not mutation).
#
# Two cross-row invariants live here (not the schema — they need the session):
#   1. Single-primary: a producer has exactly one primary location while ≥1
#      exists. First create is forced primary; setting one primary clears the
#      others; deleting the primary promotes the oldest survivor.
#   2. Same-city label: a location whose city already exists for the producer
#      must carry a non-empty label (map tooltip disambiguation, epic rule).
# ============================================================================


# MEH-4467: the three writes below are the whole of what saving a location
# means, for the owner (this file, services/mcp_owner_hours.py) and for the
# admin (routers/admin_producer_locations.py). Who may touch the row, the text
# check and the admin ping stay with each caller.


@router.get("/locations", response_model=list[ProducerLocationOwnerOut])
def list_my_locations(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[ProducerLocationOwnerOut] | list[ProducerLocation]:
    return locations_of(db, user.producer_id)  # type: ignore[arg-type]


@router.post("/locations", response_model=ProducerLocationOwnerOut, status_code=201)
@limiter.limit("60/hour")
def create_my_location(
    request: Request,
    data: ProducerLocationCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> ProducerLocationOwnerOut | ProducerLocation:
    return create_owner_location(db, user, data, background_tasks)


@router.put("/locations/{location_id}", response_model=ProducerLocationOwnerOut)
@limiter.limit("60/hour")
def update_my_location(  # noqa: PLR0913 — all 6 args are FastAPI-injected (slowapi request, path id, body, BackgroundTasks, auth dep, db dep); MEH-2073 chunk 2 added the notify hop
    # REUSES: backend/app/routers/producer_recipes.py:231 — same handler
    # shape, same waiver, same reason (a DI signature is not complexity).
    request: Request,
    location_id: UUID,
    data: ProducerLocationUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> ProducerLocationOwnerOut | ProducerLocation:
    return update_owner_location(db, user, location_id, data, background_tasks)


@router.delete("/locations/{location_id}", status_code=204)
@limiter.limit("60/hour")  # MEH-3022
def delete_my_location(
    request: Request,  # required by slowapi (MEH-3022)
    location_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> None:
    delete_owner_location(db, user, location_id, background_tasks)
