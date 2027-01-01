"""
Module:   product_order_offer
Purpose:  What a business offers for on-site ordering: the owner sets her
          weekly windows and each product's ordering fields, and anyone can
          read the resulting order menu of a business that takes orders.
Touches:  DB tables producer_order_windows (whole-list replace) and products
          (four ordering columns). Reads producer_order_settings. No outbound
          message.
Does NOT: create or change an order (stage 2b of MEH-3216). Does NOT accept a
          price: products.price_min / price_max stay owned by the product
          routes in producer_me.py. Does NOT show a product that contains
          alcohol unless an admin marked the business as licensed.
Related:  app/services/product_order_guards.py (the flag gate, the settings
          row), app/services/product_order_slots.py (the slots),
          app/schemas/product_order_offer.py (the shapes)
History:  MEH-3262 (creation; stage 2a of MEH-3216); MEH-3263 (the two
          shared reads moved to services/product_order_menu.py); MEH-3216
          gaps (GET of the owner's products with their ordering fields);
          MEH-4344 (PATCH: one change to many products, «בחירת כמה»);
          MEH-3746 (the owner's preview of her own order menu); MEH-4467 (who
          sells, on its own request and no longer in the menu); daily stock
          (27/11: a product's and its variants' day limits, units left per
          offered day in the menu, the prep list «מה להכין»)

A file of its own because producer_me.py is on the file-size baseline and
does not grow (code-execution.md §16).
"""

from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth import get_current_user_optional, require_producer
from app.database import get_db
from app.api_errors import api_error_detail
from app.models.catalog import ProducerLocation, ProductVariant
from app.models.models import Producer, Product, User
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.rate_limit import limiter
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    default_order_settings,
    order_settings,
    require_product_orders_enabled,
)
from app.schemas.product_order_offer import (
    BULK_FIELDS,
    MyProductsOrderingOut,
    OrderMenuOut,
    PrepDoneIn,
    PrepListOut,
    OrderWindowsIn,
    OrderWindowsOut,
    ProductOrderingIn,
    ProductOrderingOut,
    ProductsOrderingBulkIn,
    ProductsOrderingBulkOut,
)
from app.services import order_places  # MEH-4180
from app.services import product_daily_stock  # daily stock (27/11)
from app.services import prep_done  # MEH-4821
from app.services import product_options  # MEH-4572
from app.services import product_variants  # MEH-4467: is_priced
from app.services import product_restock  # «לעדכן אותי» (MEH-4000 follow-up)
from app.services import product_order_delivery as delivery  # MEH-3970
from app.services.delivery_zones import follow_order_hours, zone_names  # MEH-4157
from app.services.edit_conflict import merge_with_newer  # MEH-3625
from app.services.order_access import OrderAccess, require_order_access
from app.services.owner_products import own_pairs
from app.services.product_weekdays import season_is_over
from app.services.product_order_menu_view import (
    menu_body as _menu_body,
)  # MEH-2109: shared with the MCP
from app.services.owner_products import apply_ordering
from app.services.product_order_menu import (
    takes_orders,
    windows,
)
from app.services.producer_queries import get_producer_or_404
from app.schemas.seller_details import SellerDetailsOut  # MEH-4467
from app.services.seller_details import SellerDetails, seller_details  # MEH-4467
from app.utils.clock import israel_today, utc_now

me_router = APIRouter(tags=["product-orders"])
public_router = APIRouter(tags=["product-orders"])

NOT_FOUND_DETAIL = "לא נמצא"
PRODUCT_NOT_FOUND_DETAIL = "המוצר לא נמצא"
ORDERABLE_NEEDS_PRICE_DETAIL = "כדי לאפשר הזמנה של המוצר צריך לקבוע לו מחיר"
VARIANT_NOT_FOUND_DETAIL = "האפשרות לא נמצאה במוצר הזה"


def _product_not_found() -> HTTPException:
    """One 404 for a product that is not the business's, used by the per-row
    and the bulk route (MEH-4344), so the copy lives in one place."""
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=PRODUCT_NOT_FOUND_DETAIL
    )


def _own_producer_id(user: User) -> Any:
    """The caller's own business; no business id is taken from the request."""
    if not user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    return user.producer_id


@me_router.get(
    "/producers/me/order-windows",
    response_model=OrderWindowsOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("120/minute")
def get_my_order_windows(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    return _week(db, _own_producer_id(user))


@me_router.put(
    "/producers/me/order-windows",
    response_model=OrderWindowsOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("30/hour")
def put_my_order_windows(
    request: Request,
    body: OrderWindowsIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Replace the business's whole week. The list is capped by the schema,
    so the table cannot grow past 28 rows a business (MEH-3022)."""
    producer_id = _own_producer_id(user)
    replace_week(db, producer_id, body)
    db.commit()
    return _week(db, producer_id)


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


def _week(db: Session, producer_id: Any) -> dict[str, Any]:
    producer = db.query(Producer).filter(Producer.id == producer_id).one()
    return {
        "windows": windows(db, producer_id),
        "delivery_priced": delivery.can_price_some_city(db, producer),
        "pickup_points": [
            {"id": p.id, "label": p.label, "city": p.city}
            for p in order_places.pickup_points(db, producer_id)
        ],
        "delivery_zones": sorted(zone_names(producer)),
    }


@me_router.get(
    "/producers/me/products/ordering",
    response_model=MyProductsOrderingOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("120/minute")
def get_my_products_ordering(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The caller's own products with their ordering fields, in the order her
    business page shows them. Bounded by the products cap (limits.py)."""
    return {"products": _my_products(db, _own_producer_id(user))}


def _one_tap(p: Product) -> bool:
    """«מתאים גם» offers only what one tap adds: no size or add-on to choose,
    no alcohol, still sold (frontend/lib/product-pairs.js checks the rest)."""
    return not (
        p.contains_alcohol
        or len(p.variants) > 1
        or product_options.dish_groups(p)
        or season_is_over(p)
    )


def _my_products(db: Session, producer_id: Any) -> list[dict[str, Any]]:
    rows = (
        db.query(Product)
        .filter(
            Product.producer_id == producer_id,
            Product.is_draft.is_(False),  # MEH-2312: the owner never sees drafts
        )
        .order_by(Product.position.asc().nullslast(), Product.name)
        .all()
    )
    # MEH-4000 follow-up: buyers waiting for each product («לעדכן אותי»).
    waiting = product_restock.waiting_counts(db, [p.id for p in rows])
    return [
        {
            "id": p.id,
            "restock_waiting": waiting.get(p.id, 0),
            "name": p.name,
            "has_price": product_variants.is_priced(p),  # MEH-4467
            "is_orderable": p.is_orderable,
            "in_stock": p.in_stock,
            "price_unit": p.price_unit,
            "contains_alcohol": p.contains_alcohol,
            "daily_limit": p.daily_limit,
            "lead_days": p.lead_days,
            "min_order_qty": p.min_order_qty,
            "order_qty_step": p.order_qty_step,
            "pairs_with": p.pairs_with,
            "can_pair": _one_tap(p),
            "ships": bool(p.ships) and not p.contains_alcohol,  # MEH-4293
            "variants": p.variants,
        }
        for p in rows
    ]


@me_router.patch(
    "/producers/me/products/ordering",
    response_model=ProductsOrderingBulkOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("60/hour")
def patch_products_ordering(
    request: Request,
    body: ProductsOrderingBulkIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4344: one change to many of the caller's own products («בחירת
    כמה»), in one call instead of one PUT each. Every id must be one of her
    own non-draft products, or nothing is written (404). A product with no
    price is not opened for ordering; it is listed in `needs_price`."""
    # REUSES: put_product_ordering above — own-business scope, drafts hidden.
    producer_id = _own_producer_id(user)
    wanted = set(body.product_ids)
    products = (
        db.query(Product)
        .filter(
            Product.id.in_(wanted),
            Product.producer_id == producer_id,
            Product.is_draft.is_(False),  # MEH-2312
        )
        .all()
    )
    if len(products) != len(wanted):
        raise _product_not_found()
    fields = body.model_dump(include=set(BULK_FIELDS), exclude_unset=True)
    needs_price: list[Any] = []
    for product in products:
        change = dict(fields)
        if change.get("is_orderable") and not product_variants.is_priced(product):
            change.pop("is_orderable")
            needs_price.append(product.id)
        apply_ordering(product, change)
    db.commit()
    # MEH-4000 follow-up: back in stock on an open menu → the waiting buyers.
    # Only a change that can put a product back on the menu can owe them.
    if fields.keys() & {"in_stock", "is_orderable"}:
        for product in products:
            db.refresh(product)
            product_restock.take_due(db, product)
    return {"products": _my_products(db, producer_id), "needs_price": needs_price}


@me_router.put(
    "/producers/me/products/{product_id}/ordering",
    response_model=ProductOrderingOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("120/hour")
def put_product_ordering(
    request: Request,
    product_id: UUID,
    body: ProductOrderingIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Set one product's ordering fields. The lookup is scoped to the caller's
    own business, so another business's product is a 404, not a 403."""
    product = (
        db.query(Product)
        .filter(
            Product.id == product_id,
            Product.producer_id == _own_producer_id(user),
            Product.is_draft.is_(False),  # MEH-2312: the owner never sees drafts
        )
        .first()
    )
    if product is None:
        raise _product_not_found()
    if body.is_orderable and not product_variants.is_priced(product):  # MEH-4467
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=ORDERABLE_NEEDS_PRICE_DETAIL,
        )
    # MEH-2936: exclude_unset — an omitted price_unit keeps the stored one.
    fields = body.model_dump(exclude_unset=True)
    product_daily_stock.refuse_quantity_rule(
        product, fields, {v.id: v.daily_limit for v in body.variant_limits or []}
    )
    if "pairs_with" in fields:
        fields["pairs_with"] = own_pairs(db, product, body.pairs_with)
    _set_variant_limits(product, body)
    fields.pop("variant_limits", None)
    apply_ordering(product, fields)
    db.commit()
    db.refresh(product)
    # MEH-4000 follow-up: in stock on an open menu → one email per waiting buyer.
    product_restock.take_due(db, product)
    return product


def _set_variant_limits(product: Product, body: ProductOrderingIn) -> None:
    """Daily stock: each listed variant's own limit. A variant of another
    product is a 404, so nothing is written for any of them."""
    if body.variant_limits is None:
        return
    own: dict[Any, ProductVariant] = {v.id: v for v in product.variants}
    if any(item.id not in own for item in body.variant_limits):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=VARIANT_NOT_FOUND_DETAIL
        )
    for item in body.variant_limits:
        own[item.id].daily_limit = item.daily_limit  # type: ignore[assignment]


def _takes_orders_or_404(
    db: Session, producer_id: UUID, user: User | None
) -> tuple[Producer, ProducerOrderSettings]:
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    row = order_settings(db, producer_id)
    if not takes_orders(producer, row, user):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )
    assert producer is not None and row is not None  # takes_orders() said so
    return producer, row


@public_router.get(
    "/producers/{producer_id}/order-menu",
    response_model=OrderMenuOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("60/minute")
def get_order_menu(
    request: Request,
    producer_id: UUID,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """What can be ordered from this business, and when.

    One 404 for every "no": unknown business, a business not shown on the
    site, a test business (except to an admin), ordering never switched on,
    or switched off.
    """
    producer, row = _takes_orders_or_404(db, producer_id, user)
    return _menu_body(db, producer, row, utc_now())


@public_router.get(
    "/producers/{producer_id}/seller",
    response_model=SellerDetailsOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("20/minute")
def get_order_seller(
    request: Request,
    producer_id: UUID,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> SellerDetails:
    """Who sells (MEH-4467): asked for when «פרטי המוכר» is opened in the order
    form, and only while the business takes orders. Never part of the menu."""
    producer, _ = _takes_orders_or_404(db, producer_id, user)
    return seller_details(db, producer)


@me_router.get(
    "/producers/me/order-menu/preview",
    response_model=OrderMenuOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("60/minute")
def get_my_order_menu_preview(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3746: the caller's own order menu, exactly as a buyer would get it,
    BEFORE ordering is switched on — the public route 404s until then, so the
    owner could not see what her settings do. No `takes_orders()` gate here:
    only her own business is read (no id is taken from the request), and a
    business that never saved settings gets the defaults, unsaved. Read only:
    the preview cannot place an order (MEH-3691 refuses an owner's order)."""
    producer_id = _own_producer_id(user)
    producer = get_producer_or_404(db, producer_id)
    row = order_settings(db, producer_id)
    if row is None:
        # Transient, never added to the session: nothing is written.
        row = ProducerOrderSettings(**default_order_settings(db, producer_id))
    body = _menu_body(db, producer, row, utc_now())
    # Her own number. Before she typed one the preview shows the seller line
    # without it, which is what is missing.
    body["business_id_number"] = row.business_id_number or ""
    body["seller_address"] = row.seller_address
    return body


@me_router.get(
    "/producers/me/orders/prep",
    response_model=PrepListOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("120/minute")
def get_my_prep_list(
    request: Request,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Daily stock: «מה להכין» — per Israel day from today for a week, how
    many of each product and variant are ordered (confirmed / still waiting),
    with the limit, and the day's group buys and surprise bags (MEH-4462).
    Counts only, no customer: staff read it too."""
    return {
        "days": product_daily_stock.prep_list(
            db, access.producer_id, israel_today(), access.scope
        )
    }


@me_router.put(
    "/producers/me/orders/prep/done",
    status_code=204,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("240/minute")
def put_my_prep_done(
    request: Request,
    body: PrepDoneIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> None:
    """MEH-4821: «הוכן» on one line of «מה להכין», for whoever prepares: staff
    too. Only a day the list shows; an unknown key marks nothing anyone sees."""
    today = israel_today()
    if not today <= body.day < today + timedelta(days=product_daily_stock.PREP_DAYS):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=api_error_detail(
                "prep_day_out_of_range",
                "אפשר לסמן מה הוכן רק להיום או לימים הקרובים.",
            ),
        )
    prep_done.save_mark(db, access.producer_id, body.day, body.key, body.qty, today)
    db.commit()
