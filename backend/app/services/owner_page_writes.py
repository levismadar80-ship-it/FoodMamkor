# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner page tools PR)
"""
Module:   owner_page_writes
Purpose:  The owner's product create/update/delete and availability (pause,
          vacation) saves, as functions both the dashboard routes and the
          owner MCP tools call, so an AI app saves exactly what the
          dashboard saves: same checks, same AI review, same alerts.
Touches:  products, product_tags, producers (availability columns) ·
          BackgroundTasks (admin content ping, favourite alerts, stamp check,
          the allergen email to bag and order holders).
Does NOT: route, rate-limit or authenticate (routers/producer_me.py and
          services/mcp_owner_page_writes.py do), or save the business card
          (services/producer_owner_update.py update_owner_producer).
Related:  routers/producer_me.py create_my_product / update_my_product /
          delete_my_product / set_availability_state · services/owner_products.py (the lookup
          and the row rules) · services/mcp_owner_page_writes.py.
History:  moved verbatim from routers/producer_me.py for the owner MCP page
          tools (08/12/2026, refs MEH-2109). One change: set_owner_availability
          takes the producer, and the 404 for a missing one stays in the router.
          delete_owner_product moved the same way (13/12/2026, owner MCP
          delete_product). MEH-4406: a stamp sent to review is queued for the
          AI check that approves it on a full match (packaging_stamp_auto).
          MEH-4467: a change of a product's allergens reaches whoever holds a
          bag of it or an open order with it.
"""

from datetime import datetime, timezone
from typing import Any

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.limits import enforce_cap
from app.models import Producer, Product, RescueOffer, RescueOrder, User
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProductOrder,
    ProductOrderItem,
)
from app.schemas.catalog import OwnerProductCreate, OwnerProductOut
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
from app.services.edit_conflict import PRODUCT_LINKED, merge_row_edit  # MEH-3625
from app.services.image_ownership import assert_own_new_images, assert_own_upload
from app.services.owner_products import (
    apply_product_update,
    clear_featured,
    own_pairs,
    own_product_or_404,
    product_count,
    remove_synced_product,
    synced_from_live_source,
)
from app.services.packaging_stamp import (
    StampSnapshot,
    refresh_stamp_status,
    stamp_changed,
    stamp_snapshot,
)
from app.services.packaging_stamp_auto import auto_review_stamp  # MEH-4406
from app.services.producer_owner_update import _test_cause
from app.services.product_copy import copy_hidden_fields, copy_options
from app.services.product_tags import sync_owner_tags, tag_columns
from app.services.registration_emails import send_pickup_updated
from app.utils.clock import utc_now


def create_owner_product(
    db: Session, user: User, data: ProductCreate, background_tasks: BackgroundTasks
) -> Product:
    """POST /producers/me/products, end to end (commits)."""
    # MEH-3022: per-business cap (app/limits.py).
    enforce_cap(
        product_count(db, user.producer_id),
        "products",
    )
    # «שכפול»: started from one of her products (services/product_copy.py).
    copy_of = data.copy_of if isinstance(data, OwnerProductCreate) else None
    source = (
        own_product_or_404(db, user.producer_id, copy_of)  # type: ignore[arg-type]
        if copy_of
        else None
    )
    fields = data.model_dump(exclude={"copy_of"})
    # The photo of the first product is already hers to show, also when the
    # admin uploaded it.
    assert_own_new_images(user, data.image_url, source and source.image_url)  # MEH-3247
    assert_own_upload(user, data.packaging_stamp_url)  # MEH-4254: strict, ours only
    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    approved_edit.check_product(  # MEH-3261
        background_tasks,
        producer,
        None,
        fields,
        bool(producer and _test_cause(producer, user)),
    )
    product = Product(producer_id=user.producer_id, **fields)
    if source:
        copy_hidden_fields(source, product, data.model_fields_set)
    refresh_stamp_status(product, stamp_snapshot(None))  # MEH-4254
    sync_owner_tags(product, user.id)  # type: ignore[arg-type]  # MEH-4237
    db.add(product)
    if source:
        db.flush()
        copy_options(db, source, product)
    db.commit()
    db.refresh(product)
    _queue_stamp_review(background_tasks, product, stamp_snapshot(None))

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
            body=product.name,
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
    data = merge_row_edit(  # MEH-3625
        db, product, data, OwnerProductOut, linked=PRODUCT_LINKED
    )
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
    if "pairs_with" in payload:
        payload["pairs_with"] = own_pairs(db, product, payload["pairs_with"])
    before = stamp_snapshot(product)  # MEH-4254
    declared = _allergen_lists(product)  # MEH-4467
    apply_product_update(product, payload)  # MEH-3569
    refresh_stamp_status(product, before)  # MEH-4254
    sync_owner_tags(product, user.id, tags_before)  # type: ignore[arg-type]  # MEH-4237
    db.commit()
    db.refresh(product)
    _queue_stamp_review(background_tasks, product, before)
    if _allergen_lists(product) != declared:
        _tell_allergen_holders(db, product, background_tasks)
    return product


def _allergen_lists(product: Product) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """What a product declares, «מכיל» and «עלול להכיל», in a stable order."""
    return (
        tuple(sorted(product.allergens or [])),
        tuple(sorted(product.may_contain or [])),
    )


def _tell_allergen_holders(
    db: Session, product: Product, background_tasks: BackgroundTasks
) -> int:
    """MEH-4467: the product's allergens changed. Tell whoever reserved a bag
    of that one item (rescue_reads._allergens shows the product's own list) or
    holds an open order with it. An order without a verified account has no
    email, as in order_places._waiting_buyers. The usual bag of the business
    is booking_cancellations.tell_bag_allergens_changed."""
    now = utc_now()
    bags = (
        db.query(User.email)
        .join(RescueOrder, RescueOrder.user_id == User.id)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .filter(
            RescueOffer.product_id == product.id,
            RescueOffer.pickup_end > now,
            RescueOrder.status == "reserved",
        )
    )
    orders = (
        db.query(User.email)
        .join(ProductOrder, ProductOrder.user_id == User.id)
        .join(ProductOrderItem, ProductOrderItem.order_id == ProductOrder.id)
        .filter(
            ProductOrderItem.product_id == product.id,
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
            ProductOrder.slot_end > now,
            User.email_verified.is_(True),
        )
    )
    emails = {str(e) for (e,) in bags.union(orders) if e}
    producer = db.get(Producer, product.producer_id)
    name = str(producer.name) if producer else ""
    for email in sorted(emails):
        background_tasks.add_task(
            send_pickup_updated,
            email,
            f"«{product.name}» מ{name}",
            f"{name} עדכנו את רשימת האלרגנים של «{product.name}». כדאי לבדוק אותה.",
            ("להזמנות שלי", f"{settings.frontend_url}/my-orders"),
            test_cause=bool(producer and producer.is_test),
        )
    return len(emails)


def _queue_stamp_review(
    background_tasks: BackgroundTasks, product: Product, before: StampSnapshot
) -> None:
    """MEH-4406: a stamp this save sent to review is read once by the AI and
    approved when everything matches; a save that left it as it was reads
    nothing (no AI spend on a price edit). A product given a new name waits
    for the admin: the photo cannot say which product it belongs to."""
    if product.packaging_stamp_status != "pending" or not stamp_changed(
        product, before
    ):
        return
    after = stamp_snapshot(product)
    background_tasks.add_task(
        auto_review_stamp,
        product.id,  # type: ignore[arg-type]
        str(after[1]),
        str(after[0]),
        str(after[2]),
    )


def set_owner_availability(
    db: Session, producer: Producer, data: AvailabilityStateUpdate
) -> dict[str, Any]:
    """POST /producers/me/availability-state after the producer lookup (commits)."""
    # Value membership stays a 400 before any write (preserves existing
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


def delete_owner_product(db: Session, product: Product) -> bool:
    """Remove the owner's product and commit. True when the row was deleted;
    False when a connected source still sends it, so it is only hidden (a
    deleted row would come back as a new draft on the next sync, ADR-044 §7).
    The caller has already checked the product is hers (own_product_or_404)."""
    clear_featured(product.producer, product)
    if synced_from_live_source(db, product):
        remove_synced_product(product)
        db.commit()
        return False

    # MEH-375 (YF-2): capture image_url BEFORE db.delete; destroy after
    # commit per the external-cleanup rule. Truthy guard skips the
    # logger spam for products that never had an image.
    old_image_url = product.image_url

    db.delete(product)
    db.commit()

    if old_image_url:
        from app.cloudinary_utils import destroy_image

        destroy_image(
            old_image_url,  # type: ignore[arg-type, unused-ignore]
            context="producer_me.delete_my_product image",
            db=db,  # MEH-3247
        )
    return True
