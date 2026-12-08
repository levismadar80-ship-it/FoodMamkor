# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner page tools PR)
"""
Module:   owner_page_writes
Purpose:  The owner's product create/update and availability (pause,
          vacation) saves, as functions both the dashboard routes and the
          owner MCP tools call, so an AI app saves exactly what the
          dashboard saves: same checks, same AI review, same alerts.
Touches:  products, product_tags, producers (availability columns) ·
          BackgroundTasks (admin content ping, favourite alerts).
Does NOT: route, rate-limit or authenticate (routers/producer_me.py and
          services/mcp_owner_page_writes.py do), or save the business card
          (services/producer_owner_update.py update_owner_producer).
Related:  routers/producer_me.py create_my_product / update_my_product /
          set_availability_state · services/owner_products.py (the lookup
          and the row rules) · services/mcp_owner_page_writes.py.
History:  moved verbatim from routers/producer_me.py for the owner MCP page
          tools (08/12/2026, refs MEH-2109). No behaviour change.
"""

from datetime import datetime, timezone
from typing import Any

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

from app.limits import enforce_cap
from app.models import Producer, Product, User
from app.schemas.schemas import (
    WRITABLE_AVAILABILITY_STATES,
    AvailabilityStateUpdate,
    ProductCreate,
    ProductUpdate,
)
from app.services import approved_edit_moderation as approved_edit  # MEH-3261
from app.services.availability_validation import (
    AvailabilityValidationError,
    resolve_vacation_until,
    validate_transition,
)
from app.services.image_ownership import assert_own_new_images, assert_own_upload
from app.services.owner_products import apply_product_update
from app.services.packaging_stamp import refresh_stamp_status, stamp_snapshot
from app.services.producer_owner_update import _test_cause
from app.services.product_tags import sync_owner_tags, tag_columns
from app.utils.clock import utc_now


def create_owner_product(
    db: Session, user: User, data: ProductCreate, background_tasks: BackgroundTasks
) -> Product:
    """POST /producers/me/products, end to end (commits)."""
    # MEH-3022: per-business cap (app/limits.py).
    enforce_cap(
        db.query(Product).filter(Product.producer_id == user.producer_id).count(),
        "products",
    )
    assert_own_new_images(user, data.image_url)  # MEH-3247
    assert_own_upload(user, data.packaging_stamp_url)  # MEH-4254: strict, ours only
    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    approved_edit.check_product(  # MEH-3261
        background_tasks,
        producer,
        None,
        data.model_dump(),
        bool(producer and _test_cause(producer, user)),
    )
    product = Product(producer_id=user.producer_id, **data.model_dump())
    refresh_stamp_status(product, stamp_snapshot(None))  # MEH-4254
    sync_owner_tags(product, user.id)  # type: ignore[arg-type]  # MEH-4237
    db.add(product)
    db.commit()
    db.refresh(product)

    # PR #404 (3b7e3ea5, "audit Gap A"): notify favoriting users who opted in
    # for new-product alerts. Wires the previously-orphaned "new_product"
    # alert_type (see _ALERT_COL in routers/alerts.py). No Linear ticket was
    # ever assigned — the original marker was a literal, unresolvable MEH-XXX.
    producer_name = producer.name if producer else "בית העסק"
    from app.routers.alerts import AlertContent, fire_alerts

    background_tasks.add_task(
        fire_alerts,
        db,
        user.producer_id,  # type: ignore[arg-type]
        "new_product",
        AlertContent(
            title=f"מוצר חדש מ{producer_name}",
            body=product.name,  # type: ignore[arg-type]
            url=f"/producer/{user.producer_id}",
        ),
    )
    return product


def update_owner_product(
    db: Session,
    user: User,
    product: Product,
    data: ProductUpdate,
    background_tasks: BackgroundTasks,
) -> Product:
    """PUT /producers/me/products/{id} after the ownership lookup (commits)."""
    # MEH-4237: lock the row, so two saves at once (a double tap) cannot both
    # insert the same product_tags row and 500 on its unique constraint.
    db.refresh(product, with_for_update=True)
    tags_before = tag_columns(product)
    payload = data.model_dump(exclude_unset=True)
    assert_own_new_images(user, payload.get("image_url"), product.image_url)  # MEH-3247
    assert_own_upload(  # MEH-4254: strict, ours only
        user, payload.get("packaging_stamp_url"), product.packaging_stamp_url
    )
    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    approved_edit.check_product(  # MEH-3261
        background_tasks,
        producer,
        product,
        payload,
        bool(producer and _test_cause(producer, user)),
    )
    before = stamp_snapshot(product)  # MEH-4254
    apply_product_update(product, payload)  # MEH-3569
    refresh_stamp_status(product, before)  # MEH-4254
    sync_owner_tags(product, user.id, tags_before)  # type: ignore[arg-type]  # MEH-4237
    db.commit()
    db.refresh(product)
    return product


def set_owner_availability(
    db: Session, user: User, data: AvailabilityStateUpdate
) -> dict[str, Any]:
    """POST /producers/me/availability-state, end to end (commits)."""
    # Value membership stays a 400 before the DB hit (preserves existing
    # contract); the transition + return-date guards run against the
    # producer's current state below (AUD-039/040).
    # MEH-2758: pause-only — the read-side enum is wider than what may be written.
    if data.state not in WRITABLE_AVAILABILITY_STATES:
        raise HTTPException(
            status_code=400,
            # MEH-1943 chunk 2: the allowed set moves to params, never the message.
            detail={
                "code": "invalid_availability_state",
                "message": "מצב לא תקין",
                "params": {"allowed": list(WRITABLE_AVAILABILITY_STATES)},
            },
        )

    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    if not producer:
        raise HTTPException(status_code=404, detail="בית עסק לא נמצא")

    try:
        validate_transition(producer.availability_state, data.state)  # type: ignore[arg-type]
        vacation_until = resolve_vacation_until(data.state, data.vacation_until)
    except AvailabilityValidationError as e:
        # value violation → 400; missing/past return date → 422.
        raise HTTPException(
            status_code=400 if e.kind == "value" else 422, detail=e.detail()
        ) from e

    # MEH-2271: one column. The dual-write to is_available_today +
    # availability_status is gone — ProducerListOut derives both from this
    # value, so writing them here would be a second authority over one fact.
    producer.availability_state = data.state  # type: ignore[assignment]
    producer.vacation_until = vacation_until  # type: ignore[assignment]
    producer.last_active_at = utc_now()  # type: ignore[assignment]
    # MEH-2697: stating the availability is confirming it.
    producer.availability_confirmed_at = datetime.now(timezone.utc)  # type: ignore[assignment]
    db.commit()
    return {
        "availability_state": producer.availability_state,
        "vacation_until": producer.vacation_until.isoformat()
        if producer.vacation_until
        else None,
    }
