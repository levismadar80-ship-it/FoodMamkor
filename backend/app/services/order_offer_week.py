# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   order_offer_week
Purpose:  Save the week of an owner's order times, after checking its places.
Does NOT: hold a route; routers/product_order_offer.py does.
Related:  backend/app/routers/product_order_offer.py.
History:  Moved out of routers/product_order_offer.py, unchanged, because other files use it too (MEH-4467).
"""

from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.catalog import ProducerLocation
from app.models.models import Producer
from app.models.product_orders import ProducerOrderWindow
from app.schemas.product_order_offer import OrderWindowsIn, OrderWindowsOut
from app.services import order_places
from app.services.delivery_zones import follow_order_hours, zone_names
from app.services.edit_conflict import merge_with_newer
from app.services.product_order_menu import windows


def replace_week(db: Session, producer_id: Any, body: OrderWindowsIn) -> None:
    """Swap the business's whole week for `body`, without committing. Shared
    with the admin's on-behalf route (MEH-4022), so both write it one way."""
    # Two saves at once would each delete and then insert, leaving both weeks
    # (up to 56 rows, past the cap). The row lock makes the second one wait.
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).with_for_update().one()
    )
    if body.seen:  # MEH-3625: under the lock, against the week being replaced
        stored = OrderWindowsOut(windows=windows(db, producer_id))
        body = merge_with_newer(
            body,
            {"windows": stored.model_dump(mode="json")["windows"]},
            unordered=("windows",),
        )
        if "windows" not in body.model_fields_set:
            return  # untouched here, changed in another window: that one stays
    body = check_places(db, producer, body)
    db.query(ProducerOrderWindow).filter(
        ProducerOrderWindow.producer_id == producer_id
    ).delete(synchronize_session=False)
    for window in body.windows:
        db.add(ProducerOrderWindow(producer_id=producer_id, **window.model_dump()))
    follow_order_hours(db, producer)  # Refs MEH-4467: the page's days per zone


def check_places(
    db: Session, producer: Producer, body: OrderWindowsIn
) -> OrderWindowsIn:
    """MEH-4157: a window names only this business's own pickup points and
    delivery zones (IDOR: a point id of another business is refused, with the
    same words as an unknown id, so nothing tells whether it exists).

    MEH-4187: a window at her own location that is no longer a pickup point
    (turned into a branch) is dropped, not refused, so a save she did not
    cause cannot block her week."""
    wanted_points = {w.location_id for w in body.windows if w.location_id}
    if wanted_points:
        kinds = {
            row.id: row.kind
            for row in db.query(ProducerLocation.id, ProducerLocation.kind).filter(
                ProducerLocation.producer_id == producer.id,
                ProducerLocation.id.in_(wanted_points),
            )
        }
        if wanted_points - set(kinds):
            raise HTTPException(
                status_code=422,
                detail=api_error_detail(
                    "order_window_unknown_point",
                    "הנקודה הזאת לא נמצאת בנקודות האיסוף שלכם. בחרו נקודה אחרת.",
                ),
            )
        stale = {
            pid
            for pid, kind in kinds.items()
            if kind not in order_places.ORDER_POINT_KINDS
        }
        if stale:
            body = body.model_copy(
                update={
                    "windows": [w for w in body.windows if w.location_id not in stale]
                }
            )
    wanted_zones = {w.zone_name for w in body.windows if w.zone_name}
    if wanted_zones - zone_names(producer):
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "order_window_unknown_zone",
                "האזור הזה לא נמצא באזורי המשלוח שלכם. בחרו אזור אחר.",
            ),
        )
    return body
