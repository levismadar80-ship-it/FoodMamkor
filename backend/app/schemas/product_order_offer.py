"""
Module:   product_order_offer
Purpose:  Request/response shapes for what a business offers for on-site
          ordering: its weekly windows, a product's ordering fields, and the
          public order menu.
Touches:  No side effects. Pure Pydantic.
Does NOT: model an order — those shapes arrive with the order route (stage
          2b of MEH-3216). Does NOT carry a price in any request: the price
          lives on the product and is read by the server.
Related:  app/routers/product_order_offer.py, app/models/product_orders.py
History:  MEH-3262 (creation; stage 2a of MEH-3216); MEH-3216 gaps (the
          owner's product list for the two ordering switches); MEH-4157 (a
          window per pickup point or delivery zone)
"""

from datetime import date, datetime, time
from typing import Any, Literal
from uuid import UUID

from app.schemas.product_sale import (
    QtyDiscountStep,
    MultiBuyOut,
    ProductSaleOut,
)  # sale price, «3 ב-100» (26/12)
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.product_options import ProductOptionGroupOut  # MEH-4572
from app.limits import MAX_PRODUCTS, MAX_VARIANTS_PER_PRODUCT, cap_list
from app.models.product_orders import (
    PRODUCT_LEAD_DAYS_MAX,
    PRODUCT_ORDER_MAX_WINDOWS,
    PriceUnit,
)
from app.schemas.product_order_buy import OrderFulfilment
from app.schemas.rescue import UtcDatetimeOut  # MEH-4462
from app.schemas.seen import SeenMixin  # MEH-3625

TOO_MANY_WINDOWS_DETAIL = f"אפשר להגדיר עד {PRODUCT_ORDER_MAX_WINDOWS} חלונות זמן"
WINDOW_ENDS_BEFORE_START_DETAIL = "שעת הסיום צריכה להיות אחרי שעת ההתחלה"
WINDOWS_OVERLAP_DETAIL = "יש שני חלונות זמן חופפים באותו יום"
# MEH-4157
WINDOW_PLACE_KIND_DETAIL = "נקודת איסוף מתאימה רק לחלון איסוף, ואזור רק לחלון משלוח"

# Equal to schemas.catalog.ZONE_NAME_MAX (a circular import keeps it apart;
# tests/test_meh4157_order_places.py compares them).
ZONE_NAME_MAX = 40

Fulfilment = Literal["pickup", "delivery"]
# MEH-2936: one definition, in models.product_orders (MEH-4423).


class OrderWindowIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # 0 = Sunday ... 6 = Saturday, as in producers.order_window.
    weekday: int = Field(..., ge=0, le=6)
    start_time: time
    end_time: time
    fulfilment: Fulfilment
    # MEH-4157: the pickup point (pickup) or delivery zone (delivery) this
    # window serves; both None = the business as a whole, as before.
    location_id: UUID | None = None
    zone_name: str | None = Field(default=None, max_length=ZONE_NAME_MAX)

    @field_validator("zone_name", mode="before")
    @classmethod
    def _blank_zone_is_none(cls, value: Any) -> Any:
        # Strip before max_length counts, so a padded 40-char name fits.
        if value is None or isinstance(value, str):
            return (value or "").strip() or None
        return value

    @field_validator("start_time", "end_time")
    @classmethod
    def _whole_minutes_no_zone(cls, value: time) -> time:
        return value.replace(second=0, microsecond=0, tzinfo=None)

    @model_validator(mode="after")
    def _ends_after_it_starts(self) -> "OrderWindowIn":
        if self.end_time <= self.start_time:
            raise ValueError(WINDOW_ENDS_BEFORE_START_DETAIL)
        if (self.location_id and self.fulfilment != "pickup") or (
            self.zone_name and self.fulfilment != "delivery"
        ):
            raise ValueError(WINDOW_PLACE_KIND_DETAIL)
        return self

    def lane(self) -> tuple[Any, ...]:
        """Windows in one lane may not overlap; two points may share an hour."""
        return (self.weekday, self.fulfilment, self.location_id, self.zone_name)


class OrderWindowsIn(SeenMixin):
    """The whole week. PUT replaces every window of the business."""

    model_config = ConfigDict(extra="forbid")

    windows: list[OrderWindowIn] = Field(..., max_length=PRODUCT_ORDER_MAX_WINDOWS)

    @field_validator("windows", mode="before")
    @classmethod
    def _cap_in_hebrew(cls, value: Any) -> Any:
        return cap_list(value, PRODUCT_ORDER_MAX_WINDOWS, TOO_MANY_WINDOWS_DETAIL)

    @model_validator(mode="after")
    def _no_overlap_within_a_day(self) -> "OrderWindowsIn":
        # Two overlapping windows of the same kind would offer the same slot
        # twice; pickup and delivery may share an hour.
        ordered = sorted(
            self.windows,
            key=lambda w: (
                w.weekday,
                w.fulfilment,
                str(w.location_id or ""),
                w.zone_name or "",
                w.start_time,
            ),
        )
        for earlier, later in zip(ordered, ordered[1:]):
            same_lane = earlier.lane() == later.lane()
            if same_lane and later.start_time < earlier.end_time:
                raise ValueError(WINDOWS_OVERLAP_DETAIL)
        return self


class OrderWindowOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    weekday: int
    start_time: time
    end_time: time
    fulfilment: Fulfilment
    location_id: UUID | None = None
    zone_name: str | None = None


class OrderWindowPointOut(BaseModel):
    id: UUID
    label: str | None = None
    city: str | None = None


class OrderWindowsOut(BaseModel):
    windows: list[OrderWindowOut]
    # MEH-3970: False when no city can be priced for a delivery (no fee for
    # the business, none on any city, or delivery switched off). Her
    # delivery windows are then not offered to buyers; the tab says why.
    delivery_priced: bool = True
    # MEH-4187: the business's pickup points, so the owner screen can offer
    # «שעות אחרות לנקודה הזו» (only with 2+) and drop a window whose point
    # is gone.
    pickup_points: list[OrderWindowPointOut] = []
    # MEH-4233: the business's delivery zone names, so the owner screen can
    # offer «שעות אחרות לאזור הזה» (a window's zone_name must be one of them).
    delivery_zones: list[str] = []


class ProductOrderingIn(BaseModel):
    """The ordering fields of one product. Every field: omitted = keep.

    MEH-4467: is_orderable, in_stock and contains_alcohol were required, so
    the screen sent the whole row as it read it, and a card read before a
    «נגמר» elsewhere put the product back on sale. Now it sends only what
    changed; an explicit null is refused. contains_alcohol stays here though
    no screen sends it any more: a tab opened before the change still does.

    MEH-2936: price_unit is optional and omitted means "keep". The owner's
    product form writes it now too, so an orders tab loaded before that edit
    must not send the old unit back over it. An explicit null is refused."""

    model_config = ConfigDict(extra="forbid")

    is_orderable: bool | None = None
    in_stock: bool | None = None
    price_unit: PriceUnit | None = None
    contains_alcohol: bool | None = None
    # Daily stock (27/11): omitted = keep; null = no limit. Same for each
    # listed variant (an id not of this product is refused by the route).
    daily_limit: int | None = Field(default=None, ge=1, le=999)
    variant_limits: list["VariantLimitIn"] | None = Field(
        default=None, max_length=MAX_VARIANTS_PER_PRODUCT
    )
    # The fewest units one order may ask for, and the step above it.
    # Omitted = keep; null = no rule.
    min_order_qty: int | None = Field(default=None, ge=2, le=99)
    order_qty_step: int | None = Field(default=None, ge=2, le=99)
    # «מתאים גם»: ids of her other products, in order. Omitted = keep; null or
    # [] = none.
    pairs_with: list[UUID] | None = Field(default=None, max_length=3)
    # MEH-3932: days ahead it must be ordered. Omitted = keep; null = none.
    lead_days: int | None = Field(default=None, ge=1, le=PRODUCT_LEAD_DAYS_MAX)
    # MEH-4293 stage 0: «אפשר לשלוח לכל הארץ». Omitted = keep.
    ships: bool | None = None

    @field_validator("price_unit")
    @classmethod
    def _no_null_unit(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("price_unit cannot be null")
        return value

    @field_validator("ships", "is_orderable", "in_stock", "contains_alcohol")
    @classmethod
    def _no_null_ships(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("cannot be null")
        return value


# The fields one bulk change may set (ProductsOrderingBulkIn).
BULK_FIELDS = frozenset({"is_orderable", "in_stock", "lead_days", "ships"})


class ProductsOrderingBulkIn(BaseModel):
    """MEH-4344: one change to many of the owner's products at once
    («בחירת כמה»). Each field omitted = keep; lead_days null = none. At least
    one field is set."""

    model_config = ConfigDict(extra="forbid")

    product_ids: list[UUID] = Field(min_length=1, max_length=MAX_PRODUCTS)
    is_orderable: bool | None = None
    in_stock: bool | None = None
    lead_days: int | None = Field(default=None, ge=1, le=PRODUCT_LEAD_DAYS_MAX)
    ships: bool | None = None  # MEH-4293 stage 0

    @model_validator(mode="after")
    def _one_change(self) -> "ProductsOrderingBulkIn":
        if not (BULK_FIELDS & self.model_fields_set):
            raise ValueError("no change")
        for name in ("is_orderable", "in_stock", "ships"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


class VariantLimitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    daily_limit: int | None = Field(default=None, ge=1, le=999)


class VariantLimitOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    daily_limit: int | None = None


class ProductOrderingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    is_orderable: bool
    in_stock: bool
    price_unit: PriceUnit
    contains_alcohol: bool
    daily_limit: int | None = None
    lead_days: int | None = None
    min_order_qty: int | None = None
    order_qty_step: int | None = None
    pairs_with: list[UUID] | None = None
    ships: bool = False  # MEH-4293 stage 0
    variants: list[VariantLimitOut] = []


class MyProductOrderingOut(ProductOrderingOut):
    """One of the owner's own products, as the orders tab lists it: enough
    to tell the products apart and to know a price is set."""

    name: str
    has_price: bool
    # «מתאים גם» may offer it beside another product (one tap adds it).
    can_pair: bool = False
    # MEH-4000 follow-up: buyers waiting for it («לעדכן אותי»).
    restock_waiting: int = 0


class MyProductsOrderingOut(BaseModel):
    products: list[MyProductOrderingOut]


class ProductsOrderingBulkOut(MyProductsOrderingOut):
    """The whole list after the change, and the products that were not opened
    because they have no price yet (MEH-4344)."""

    needs_price: list[UUID] = []


class OrderMenuVariantOut(BaseModel):
    """MEH-3617: one size or flavour, with the price the order route stores."""

    id: UUID
    name: str
    price_agorot: int
    price_is_estimate: bool
    in_stock: bool
    # During a percent sale: price_agorot is the sale price, this the regular.
    regular_agorot: int | None = None


class OrderMenuProductOut(BaseModel):
    id: UUID
    name: str
    image_url: str | None
    # Agorot. Equal min and max = an exact price; otherwise the buyer sees an
    # estimate and the business sets the final sum when it confirms.
    price_min_agorot: int
    price_max_agorot: int
    price_unit: PriceUnit
    price_is_estimate: bool
    in_stock: bool
    contains_alcohol: bool
    # A running sale: price_min_agorot is already the sale price; this
    # carries the regular price for «במקום X». None = no sale.
    sale: ProductSaleOut | None = None
    # «3 ב-100»: the order charges each full set this price. None = no deal.
    multi_buy: MultiBuyOut | None = None
    qty_discounts: list[QtyDiscountStep] | None = None
    # MEH-3618: the days the product is made, Sunday = 1 … Saturday = 64;
    # NULL = every day. The sheet offers only slots on days every line is made.
    available_weekdays: int | None = None
    # MEH-3932: the pickup day is at least today + lead_days (Israel clock);
    # NULL = no product rule. The sheet offers only such slots.
    lead_days: int | None = None
    # The first and last pickup day it is sold (Israel days, both included);
    # NULL = no bound. The sheet offers only slots between them.
    available_from: date | None = None
    available_until: date | None = None
    # The fewest units one order may take over all its lines of the product,
    # and the step above it; NULL = no rule. The order route refuses others.
    min_order_qty: int | None = None
    order_qty_step: int | None = None
    # «מתאים גם»: ids of other products on this menu.
    pairs_with: list[UUID] = []
    # MEH-4572 chunk D: {"start", "end"} HH:MM on the Israel clock, from the
    # dish's group; a slot must start inside them. NULL = any hour.
    serve_hours: dict[str, str] | None = None
    # MEH-3617: empty = no choice. One = applied without a choice. Many = the
    # buyer must pick one; `in_stock` above is false when all are out.
    variants: list[OrderMenuVariantOut] = []
    # MEH-4572: add-on and removal groups; the price of each is added to one
    # unit. Empty = the dish has none.
    option_groups: list[ProductOptionGroupOut] = []
    # MEH-4293 stage 0: the business sends it «לכל הארץ» by post or courier.
    ships: bool = False


class OrderMenuShippingOut(BaseModel):
    """MEH-4293 stage 0: the business's «משלוח לכל הארץ» terms. Present only
    while it is offered (on, with a fee)."""

    fee_agorot: int
    free_above_agorot: int | None = None
    # Business days the parcel travels after it leaves; None = not stated.
    transit_days: int | None = None


class OrderMenuStockOut(BaseModel):
    """Daily stock: units left of a product (variant_id null, counted across
    its variants) or of one variant, on one offered Israel day. Only limited
    products and variants have rows; no row = no limit."""

    day: date
    product_id: UUID
    variant_id: UUID | None = None
    left: int


class OrderMenuSlotOut(BaseModel):
    start: datetime  # UTC, with offset
    end: datetime
    # MEH-4293: a "shipping" slot is a dispatch day, not a window.
    fulfilment: OrderFulfilment
    alcohol_ok: bool
    # MEH-4180: the window's place. Both null = a whole-business window.
    location_id: UUID | None = None
    zone_name: str | None = None


class OrderMenuPointOut(BaseModel):
    """A pickup point some offered slot belongs to (MEH-4180)."""

    id: UUID
    label: str | None = None
    city: str | None = None
    address: str | None = None


SELLER_NUMBER_AFTER_RELOAD = "יופיע אחרי רענון הדף"


class OrderMenuOut(BaseModel):
    producer_id: UUID
    min_order_agorot: int | None
    cancel_cutoff_hours: int
    lead_time_hours: int
    # MEH-4012: "day" = the buyer picks a day; the hour is agreed on confirm.
    time_mode: str = "slots"
    # True: the business confirms an order by itself when it is sent (a
    # weighed line still waits for her). The order sheet and the AI ordering
    # tools say so before the buyer sends.
    auto_confirm: bool = False
    # MEH-4467: the owner's own number, in her preview only. It can be her ID
    # number, so a buyer gets it from `/producers/{id}/seller` when she opens
    # «פרטי המוכר». LEGACY(2027-02-28, MEH-4467): a page opened before this
    # change does not load without the field and prints it after «מס׳ עוסק»; ""
    # would tell her that the business never typed one.
    business_id_number: str = SELLER_NUMBER_AFTER_RELOAD
    # MEH-4467: in her preview only, as the number.
    seller_address: str | None = None
    products: list[OrderMenuProductOut]
    slots: list[OrderMenuSlotOut]
    # MEH-3216 follow-up: slots the business's cap per slot has filled; the
    # order sheet shows them as «מלא». Ordering one answers 409 (SLOT_GONE).
    full_slots: list[OrderMenuSlotOut] = []
    stock: list[OrderMenuStockOut] = []
    pickup_points: list[OrderMenuPointOut] = []
    # MEH-4561: pickup hours are set, but there is no pickup point and no main
    # address, so no pickup slot is offered. The owner's preview names it.
    pickup_needs_place: bool = False
    # MEH-4293 stage 0: None = the business does not ship.
    shipping: OrderMenuShippingOut | None = None
    # MEH-4467: an observant business on Shabbat or a festival: when orders
    # open again (the order route refuses until then). None otherwise.
    resting_until: datetime | None = None


class PrepAddOnOut(BaseModel):
    group: str
    name: str
    confirmed: int
    waiting: int


class PrepLineOut(BaseModel):
    product_id: UUID | None = None
    variant_id: UUID | None = None
    name: str
    variant_name: str | None = None
    confirmed: int
    waiting: int
    # MEH-3962: kg / 100g → the screen prints a weight, not a count.
    price_unit: str = "unit"
    limit: int | None = None
    product_limit: int | None = None
    # The first pickup or delivery that is not over yet; None = all are over.
    next_at: UtcDatetimeOut | None = None
    # MEH-4821: the line for «הוכן» ("" from a server without it), and how many
    # were ready when it was marked.
    key: str = ""
    done: int = 0
    # MEH-4572: units of each add-on over the line's orders, for the kitchen.
    add_ons: list[PrepAddOnOut] = []


class PrepGroupBuyOut(BaseModel):
    """MEH-4462: a group buy picked up that day — units, never who."""

    id: UUID
    title: str
    product_name: str
    unit: str | None = None
    units: int
    funded: bool
    next_at: UtcDatetimeOut | None = None
    key: str = ""
    done: int = 0


class PrepBagsOut(BaseModel):
    """MEH-4462: one surprise-bag offer of that day — counts, never codes."""

    id: UUID
    item_name: str | None = None
    qty_total: int
    reserved: int
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    next_at: UtcDatetimeOut | None = None
    key: str = ""
    done: int = 0


class PrepDayOut(BaseModel):
    day: date
    lines: list[PrepLineOut]
    group_buys: list[PrepGroupBuyOut] = []
    bags: list[PrepBagsOut] = []


class PrepListOut(BaseModel):
    """The owner's «מה להכין»: today and the next six Israel days."""

    days: list[PrepDayOut]


class PrepDoneIn(BaseModel):
    """«הוכן» on one line of «מה להכין» (MEH-4821): the line's own `key`, and
    how many the screen showed; 0 takes the mark off."""

    model_config = ConfigDict(extra="forbid")

    day: date
    key: str = Field(pattern=r"^[0-9a-f]{64}$")
    qty: int = Field(ge=0, le=100_000)


ProductOrderingIn.model_rebuild()
