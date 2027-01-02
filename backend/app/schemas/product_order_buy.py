"""
Module:   product_order_buy
Purpose:  Request/response shapes for an on-site order: asking for a phone
          code, sending the order, the buyer's status view, and what a
          business sends when it acts on an order.
Touches:  No side effects. Pure Pydantic.
Does NOT: carry a price in any buyer request — the server reads every price
          from the product. Does NOT expose the buyer's full phone or street
          address on the buyer view: that page opens with a token alone.
Related:  app/routers/product_order_buyer.py, app/routers/
          product_order_business.py, app/models/product_orders.py
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-4296 (BulkActionIn /
          BulkActionOut: one move on several orders)
"""

import re
from datetime import datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.validation_messages import coded
from app.api_errors import api_error_detail
from app.constants import PICKUP_CODE_PATTERN  # MEH-4443
from app.constants import TRACKING_NUMBER_PATTERN  # MEH-4467
from app.limits import cap_list
from app.models.product_orders import (
    PRODUCT_ORDER_CHANNELS,
    PRODUCT_ORDER_MAX_LINES,
    LINE_NOTE_MAX,
    PRODUCT_ORDER_MAX_QTY_PER_ITEM,
)
from app.schemas.product_options import OrderLineOptionOut  # MEH-4572
from app.schemas.product_order_gift import (  # MEH-4876
    GIFT_NEEDS_DELIVERY_DETAIL,
    GIFT_NO_REPEAT_DETAIL,
    GiftIn,
    GiftOut,
)
from app.schemas.product_orders import MAX_MIN_ORDER_AGOROT
from app.schemas.product_order_payments import OrderPaymentOut  # MEH-3962
from app.models.utc_datetime import as_utc
from app.schemas.identity_check import count_letters
from app.services.sanitization import person_name

Fulfilment = Literal["pickup", "delivery"]
# MEH-4293 stage 0: an order (not a window, not a custom request) may also be
# «משלוח לכל הארץ». Its slot is a dispatch day (product_order_shipping).
OrderFulfilment = Literal["pickup", "delivery", "shipping"]
# MEH-4821: named, so scripts/server_lists.py can write it for the site.
RunsOutChoice = Literal["remove", "replace", "ask"]

TOO_MANY_LINES_DETAIL = f"אפשר להזמין עד {PRODUCT_ORDER_MAX_LINES} מוצרים בהזמנה אחת"
DUPLICATE_PRODUCT_DETAIL = api_error_detail(
    "order_duplicate_product", "אותו מוצר מופיע פעמיים בהזמנה"
)
NAME_DETAIL = api_error_detail("order_name_needed", "צריך למלא שם")
DELIVERY_NEEDS_ADDRESS_DETAIL = api_error_detail(
    "order_address_needed", "למשלוח צריך למלא עיר וכתובת"
)
DELIVERY_NEEDS_CITY_DETAIL = api_error_detail(
    "order_city_needed", "למשלוח צריך לבחור עיר"
)
SHIPPING_NO_REPEAT_DETAIL = api_error_detail(
    "order_shipping_no_repeat", "משלוח לכל הארץ אי אפשר להזמין כל שבוע"
)
PROPOSAL_EMPTY_DETAIL = "צריך להציע מועד אחר או סכום אחר"
NOTE_DETAIL = "צריך לכתוב הסבר קצר"

_MIN_NAME_LETTERS = 2
_MIN_NOTE_LETTERS = 3


def _utc_second(value: datetime) -> datetime:
    """The UTC instant to the second; a naive time is taken as UTC (what the
    order menu hands out, minus the zone). MEH-3531: `as_utc` is the owner."""
    return as_utc(value).replace(microsecond=0)


_DIRECTION_OVERRIDES = re.compile(r"[\u202a-\u202e\u2066-\u2069]")


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    # MEH-4467: a right-to-left override turns the rest of a WhatsApp or a plain
    # text line around («050-1234567» reads backwards). No name needs one.
    cleaned = " ".join(_DIRECTION_OVERRIDES.sub("", value).split())
    return cleaned or None


# A buyer's note, and the business's decline / cancel / proposed-change note.
ORDER_NOTE_MAX = 500


# MEH-4572: one dish cannot carry more picks than its groups could hold.
MAX_LINE_OPTIONS = 40


class PhoneCodeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    producer_id: UUID
    phone: str = Field(..., max_length=20)


class PhoneKnownIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone: str = Field(..., min_length=9, max_length=20)


class PhoneKnownOut(BaseModel):
    """MEH-3684: whether this browser may order to the phone without a code."""

    known: bool


class OrderLineIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    # MEH-3617: the chosen size or flavour. None for a product with no
    # variants, or with one (the server applies it). Never a price.
    variant_id: UUID | None = None
    # MEH-4572: the picked add-ons / removals, by id. Never a price.
    option_ids: list[UUID] = Field(default_factory=list, max_length=MAX_LINE_OPTIONS)
    qty: int = Field(..., ge=1, le=PRODUCT_ORDER_MAX_QTY_PER_ITEM)
    # MEH-4073: «בלי כוסברה». Optional; blank → None.
    note: str | None = Field(default=None, max_length=LINE_NOTE_MAX)

    @field_validator("note")
    @classmethod
    def _collapse_note(cls, value: str | None) -> str | None:
        return _clean(value)


def _no_twin_lines(items: list[OrderLineIn]) -> None:
    """One line per product and variant: two sizes of one cake are two lines
    (MEH-3617), the same size twice is a mistake."""
    # MEH-4572: the same dish with other options (or other counts of one,
    # «פעמיים גבינה») is another line.
    keys = [
        (line.product_id, line.variant_id, tuple(sorted(map(str, line.option_ids))))
        for line in items
    ]
    if len(set(keys)) != len(keys):
        raise coded(DUPLICATE_PRODUCT_DETAIL)


class OrderCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    producer_id: UUID
    items: list[OrderLineIn] = Field(
        ..., min_length=1, max_length=PRODUCT_ORDER_MAX_LINES
    )
    fulfilment: OrderFulfilment
    slot_start: datetime
    customer_name: str = Field(..., max_length=200)  # MEH-4443: as users.name
    phone: str = Field(..., max_length=20)
    # MEH-3680: optional only for a logged-in buyer whose account phone is
    # verified and equals `phone`; create_order demands it from everyone else.
    code: str | None = Field(default=None, pattern=r"^[0-9]{6}$")
    delivery_city: str | None = Field(default=None, max_length=100)
    delivery_address: str | None = Field(default=None, max_length=300)
    note: str | None = Field(default=None, max_length=ORDER_NOTE_MAX)
    age_declared: bool = False
    # Chosen by the client once per attempt (a UUID): a double tap or a retry
    # after a lost answer creates one order, not two.
    idempotency_key: UUID
    # MEH-3933: «להזמין את זה שוב כל שבוע» — the same order on the same
    # weekday and time, made by the hourly job (services/product_order_repeat).
    repeat_weekly: bool = False
    # MEH-4180: the place of the chosen slot (OrderMenuSlotOut). Omitted by a
    # form from before it: the slot is then matched by time and kind.
    pickup_location_id: UUID | None = None
    delivery_zone_name: str | None = Field(default=None, max_length=40)
    # MEH-4575: where the buyer came from (`?src=` on the link, or the page
    # that sent her). A value the site does not know is dropped, never
    # refused: a stale or hand-typed link must not cost the business an order.
    channel: str | None = Field(default=None, max_length=20)
    # MEH-3216: the total the form showed when it was sent. A price that
    # changed since is refused with `order_price_changed`, never ordered in
    # silence. Omitted by a form from before it: then nothing is compared.
    expected_total_agorot: int | None = Field(default=None, ge=0)
    # MEH-4876: the order is a gift for someone else.
    gift: GiftIn | None = None
    # MEH-4875: what to do when a product runs out; «remove» is the default.
    runs_out: RunsOutChoice | None = None

    @field_validator("channel", mode="before")
    @classmethod
    def _known_channel(cls, value: Any) -> str | None:
        if not isinstance(value, str):
            return None
        cleaned = value.strip().lower()
        return cleaned if cleaned in PRODUCT_ORDER_CHANNELS else None

    @field_validator("items", mode="before")
    @classmethod
    def _cap_in_hebrew(cls, value: Any) -> Any:
        return cap_list(value, PRODUCT_ORDER_MAX_LINES, TOO_MANY_LINES_DETAIL)

    @field_validator("delivery_zone_name", mode="before")
    @classmethod
    def _blank_zone_is_none(cls, value: Any) -> Any:
        if value is None or isinstance(value, str):
            return (value or "").strip() or None
        return value

    @field_validator("slot_start")
    @classmethod
    def _slot_as_stored(cls, value: datetime) -> datetime:
        return _utc_second(value)

    @field_validator("customer_name")
    @classmethod
    def _real_name(cls, value: str) -> str:
        cleaned = person_name(_clean(value) or "")  # MEH-4900
        if count_letters(cleaned) < _MIN_NAME_LETTERS:
            raise coded(NAME_DETAIL)
        return cleaned

    @field_validator("delivery_city", "delivery_address", "note")
    @classmethod
    def _collapse(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode="after")
    def _whole_order(self) -> "OrderCreateIn":
        _no_twin_lines(self.items)
        # MEH-4293: a parcel needs the same city and address as a delivery.
        if self.fulfilment in ("delivery", "shipping") and not (
            self.delivery_city and self.delivery_address
        ):
            raise coded(DELIVERY_NEEDS_ADDRESS_DETAIL)
        if self.fulfilment == "shipping" and self.repeat_weekly:
            raise coded(SHIPPING_NO_REPEAT_DETAIL)
        if self.gift is not None:
            if self.fulfilment == "pickup":
                raise coded(GIFT_NEEDS_DELIVERY_DETAIL)
            # A repeat keeps the buyer's own details, not a recipient's.
            if self.repeat_weekly:
                raise coded(GIFT_NO_REPEAT_DETAIL)
        return self


class OrderQuoteIn(BaseModel):
    """What the order sheet asks before it sends (MEH-3216 stage 5c): the
    picks, how she gets them, and her city for a delivery. No price."""

    model_config = ConfigDict(extra="forbid")
    producer_id: UUID
    items: list[OrderLineIn] = Field(
        ..., min_length=1, max_length=PRODUCT_ORDER_MAX_LINES
    )
    fulfilment: OrderFulfilment
    delivery_city: str | None = Field(default=None, max_length=100)

    @field_validator("items", mode="before")
    @classmethod
    def _cap_in_hebrew(cls, value: Any) -> Any:
        return cap_list(value, PRODUCT_ORDER_MAX_LINES, TOO_MANY_LINES_DETAIL)

    @field_validator("delivery_city")
    @classmethod
    def _collapse(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode="after")
    def _whole_quote(self) -> "OrderQuoteIn":
        _no_twin_lines(self.items)
        if self.fulfilment == "delivery" and not self.delivery_city:
            raise coded(DELIVERY_NEEDS_CITY_DETAIL)
        return self


class OrderQuoteOut(BaseModel):
    subtotal_agorot: int
    delivery_fee_agorot: int
    total_agorot: int
    has_estimate: bool
    # MEH-4857: the total from which delivery or shipping is free, when
    # there is a fee to waive; the sheet shows how much is left to it.
    free_above_agorot: int | None = None
    # MEH-3216: this server takes `expected_total_agorot` on the order. The
    # order body forbids unknown fields and the site can go live before the
    # server, so the form sends the field only after it read this.
    # None by default: a `true` default would reach the generated client too,
    # and stand in for the answer of a server that does not know the field.
    takes_expected_total: bool | None = None
    # «3 ב-100»: what the deals took off; subtotal_agorot is already after it.
    deal_saving_agorot: int = 0


class BuyerRefIn(BaseModel):
    """How a buyer names her order: the token she got when she sent it, or —
    when she is logged in — the order id. In the body, never in the URL, so
    the token does not land in logs, history or a Referer header."""

    model_config = ConfigDict(extra="forbid")

    token: str | None = Field(default=None, min_length=20, max_length=100)
    order_id: UUID | None = None


# MEH-3180: PRODUCT_ORDER_BUYER_ANSWERS, spelled out for the API contract.
BuyerAnswer = Literal["came", "received", "not_received", "paid_more"]


class BuyerReportIn(BuyerRefIn):
    answer: BuyerAnswer


class AskChangeIn(BuyerRefIn):
    """MEH-4467: another time (one of ChangeOptionsOut.slots), another address
    in the same city, or both."""

    slot_start: AwareDatetime | None = None
    delivery_address: str | None = Field(default=None, max_length=300)

    @field_validator("delivery_address")
    @classmethod
    def _collapse_address(cls, value: str | None) -> str | None:
        return _clean(value)


class ChangeSlotOut(BaseModel):
    start: datetime
    end: datetime


class ChangeOptionsOut(BaseModel):
    slots: list[ChangeSlotOut]
    address: bool


class ChangeAnswerIn(BaseModel):
    """MEH-4467: the business's answer to the request it saw."""

    model_config = ConfigDict(extra="forbid")

    accept: bool
    asked_at: AwareDatetime


class OrderLineOut(BaseModel):
    # 26/12/2026: the line's id, which «עריכת ההזמנה» names to keep it.
    id: UUID | None = None
    # MEH-3764: what «להזמין שוב» puts back in the cart. Null once the product
    # (or variant) was deleted — the line is then shown but cannot be re-added.
    product_id: UUID | None = None
    variant_id: UUID | None = None
    name: str
    variant_name: str | None = None  # MEH-3617: «{name} · {variant_name}»
    # MEH-4572: the options picked, as copied when the order was sent.
    options: list[OrderLineOptionOut] = []
    note: str | None = None  # MEH-4073: the buyer's note on this dish
    qty: int
    unit_price_agorot: int
    # «3 ב-100»: what the deal took off this line; it costs
    # unit_price_agorot * qty - discount_agorot.
    discount_agorot: int = 0
    price_unit: str
    price_is_estimate: bool
    contains_alcohol: bool
    # MEH-4518: the product's photo today (https only), null for a free line,
    # a product with no photo, or one deleted since.
    image_url: str | None = None
    # MEH-4866: the product's «אחסון ותוקף» today, on the buyer's view of a
    # handed order only; null everywhere else (the owner's views included).
    storage_info: str | None = None


class ProposalOut(BaseModel):
    slot_start: datetime | None
    slot_end: datetime | None
    total_agorot: int | None
    note: str | None


class LateFromOut(BaseModel):
    """MEH-4035: the hand-over hour before the business said it runs late."""

    start: datetime
    end: datetime


class _OrderOut(BaseModel):
    id: UUID
    producer_id: UUID
    status: str
    fulfilment: str
    slot_start: datetime
    slot_end: datetime
    # MEH-4012: a day order («השעה בתיאום»); the hour agreed on confirming.
    time_coordinated: bool = False
    handover_start: datetime | None = None
    handover_end: datetime | None = None
    late_from: LateFromOut | None = None  # MEH-4035
    items: list[OrderLineOut]
    estimated_total_agorot: int
    final_total_agorot: int | None
    delivery_fee_agorot: int
    delivery_city: str | None
    # MEH-4180: the pickup point or delivery zone, as it read at ordering.
    place_label: str | None = None
    customer_name: str
    tracking_number: str | None = None  # MEH-4467, a parcel
    # MEH-4876: whom the gift is for; None = not a gift.
    gift_recipient_name: str | None = None
    note: str | None
    proposal: ProposalOut | None
    created_at: datetime
    expires_at: datetime | None
    # MEH-3933: set when the order belongs to a weekly repeat.
    repeat: Literal["active", "stopped"] | None = None
    # The week the repeat counts from: this order's own day may have moved once.
    repeat_slot_start: datetime | None = None
    # MEH-4390: a custom request («בקשה אישית»): no lines, priced by proposal.
    is_custom: bool = False
    # MEH-4821: a custom request with no price agreed yet: there is no sum to
    # show (services/product_order_paid.is_unpriced).
    unpriced: bool = False
    guests: int | None = None
    inspiration_image_url: str | None = None


class BuyerPunchCardOut(BaseModel):
    """«כרטיסייה ללקוחות» as the customer sees it."""

    stamps: int
    needed: int
    reward: str
    # True: the gift is hers with the next order.
    full: bool
    # False: the business switched it off; no new stamps.
    active: bool


class OwnerPunchCardOut(BaseModel):
    """The same card on the business's order card."""

    stamps: int
    needed: int
    reward: str
    # Set while a full card waits for its gift: the order to mark
    # (POST …/{id}/punch-gift).
    gift_order_id: UUID | None = None
    # The newest order a gift was marked on: the only mark that can be undone.
    last_gift_order_id: UUID | None = None


class RemovedItemOut(BaseModel):
    """MEH-4467: a line «נגמר» took off an order, as it was ordered."""

    name: str
    variant_name: str | None = None
    qty: int
    price_unit: str = "unit"


class OwnChangeRequestOut(BaseModel):
    """MEH-4467: the change this buyer asked for after the confirmation. The
    address she typed is not repeated here: whoever holds the link sees the
    page."""

    status: Literal["waiting", "accepted", "declined"]
    slot_start: datetime | None = None
    slot_end: datetime | None = None
    address: bool = False


class ChangeRequestOut(BaseModel):
    """MEH-4467: the buyer's request, for the business to answer. `asked_at`
    goes back with the answer, so an old card cannot answer a newer request."""

    asked_at: datetime
    slot_start: datetime | None = None
    slot_end: datetime | None = None
    address: str | None = None


class BuyerOrderOut(_OrderOut):
    producer_name: str
    # MEH-4066: the business's first photo, for the «ההזמנות שלי» row.
    producer_image_url: str | None = None
    # MEH-3216 stage 5a: confirmed pickups only; city only for an
    # approximate location, a pickup point by its name first (MEH-4186)
    # (services/product_order_views.pickup_address).
    pickup_address: str | None = None
    # MEH-3593: the «הוראות איסוף» of that place; never for an approximate
    # one (services/product_order_views._BuyerFacts.pickup_note).
    pickup_note: str | None = None
    # MEH-4467: a home business's private address, once a person at the
    # business confirmed this pickup (services/product_order_views.private_address).
    pickup_private_address: str | None = None
    # An agreed (confirmed/ready) pickup at a still-published exact address;
    # display text is never a route.
    pickup_navigation_address: str | None = None
    phone_masked: str
    # Present only while the order is confirmed or ready.
    pickup_code: str | None
    can_cancel: bool
    # MEH-4467: the deadline to show after sending; None when there is none.
    cancel_until: datetime | None = None
    # MEH-3620: the verified-review link, only once the order was handed.
    review_url: str | None = None
    # MEH-3976: what the business wrote when it declined or cancelled.
    business_note: str | None = None
    # MEH-4467: it expired waiting for the buyer, not for the business.
    lapsed_proposal: bool = False
    # A cancelled order she may already have paid for: the page says whom to ask.
    refund_note: bool = False
    # MEH-4467: who cancelled, so the page can say it.
    cancelled_by_business: bool = False
    # MEH-4467: she answered the reminder that she can't come at the agreed time.
    cant_come: bool = False
    # MEH-4858: the business's board showed it while it was pending.
    seen_by_business: bool = False
    # MEH-4467: what ran out and came off this order; [] = nothing.
    removed_items: list[RemovedItemOut] = []
    # Her number asked us to stop: no WhatsApp about this open order will come.
    whatsapp_off: bool = False
    # MEH-4008: the seller's business number (§14ג record after the order).
    seller_id_number: str | None = None
    # MEH-4467: the address the owner typed for «פרטי המוכר»; None = none.
    seller_address: str | None = None
    seller_city: str | None = None
    # MEH-4467: what a friend who collects it pays there; None when paid,
    # partly paid, asked for ahead or not final (product_order_paid.due_at_pickup).
    due_at_pickup_agorot: int | None = None
    # MEH-4821: what she still has to pay, less what the business logged; 0
    # once it marked the order paid. None on a closed order and before a price
    # (product_order_paid.left_agorot). The log itself stays the business's.
    left_to_pay_agorot: int | None = None
    # MEH-4199: the business's prepay link while this order is owed for at
    # its final amount (product_order_views.order_prepay_link); None otherwise.
    prepay_link: str | None = None
    # "advance" or "deposit" with a link (the button's «מראש» / «מקדמה»).
    prepay_timing: str | None = None
    # MEH-3180: the answers this order takes now ([] = it asks nothing), and
    # the one she gave.
    answer_options: list[BuyerAnswer] = []
    buyer_answer: BuyerAnswer | None = None
    # MEH-4867: she can send the business a private thank-you, or already did.
    can_thank: bool = False
    thanked: bool = False
    # MEH-4467: she may ask for another time or address, and what she asked.
    can_ask_change: bool = False
    change_request: OwnChangeRequestOut | None = None
    # Her card at this business; None when it has none.
    punch_card: BuyerPunchCardOut | None = None


class OrderCreatedOut(BuyerOrderOut):
    # Shown once. The buyer's way back to a guest order, besides verifying the
    # same phone on an account (MEH-4070, services/product_order_buyer_scope.py).
    status_token: str


class BuyerOrdersOut(BaseModel):
    orders: list[BuyerOrderOut]


class OrderMarginOut(BaseModel):
    """MEH-3962: the order's goods less their cost. Business view only."""

    materials_agorot: int
    labour_agorot: int
    left_agorot: int


class BusinessOrderOut(_OrderOut):
    customer_phone: str
    delivery_address: str | None
    gift: GiftOut | None = None  # MEH-4876
    runs_out: str | None = None  # MEH-4875; None = take it off
    change_request: ChangeRequestOut | None = None  # MEH-4467; None = none waits
    age_declared: bool
    has_estimate: bool
    # MEH-4038: the business's private note. Business view only — never on
    # _OrderOut, which the buyer's shapes extend.
    owner_note: str | None = None
    # MEH-3962: when the business marked the order paid; None = not marked.
    paid_at: datetime | None = None
    # Sapir 15/12: the buyer tapped «אני מגיע/ה לאסוף»; None = not confirmed.
    arrival_confirmed_at: datetime | None = None
    # Sapir 16/12: when a reminder with the buttons went out; None = never.
    arrival_asked_at: datetime | None = None
    # Sapir 16/12: the buyer tapped «לא מסתדר לי»; None = not.
    arrival_cant_at: datetime | None = None
    # MEH-3180: marked «לא הגיע», and the buyer says she came.
    buyer_says_came: bool = False
    # MEH-4867: when the buyer sent a private thank-you; None = she did not.
    thanked_at: datetime | None = None
    # No channel took our message about the order's status to the buyer, so the
    # card says to call (services/product_order_reach.py).
    buyer_not_reached: bool = False
    # MEH-3962: taken on and not marked paid (services/product_order_paid.is_owed).
    owed: bool = False
    # MEH-4200: "site" (the buyer sent it) or "owner" (the business added it).
    source: Literal["site", "owner"] = "site"
    # MEH-2109: the AI app a buyer sent it from; None = the site itself.
    via_app: str | None = None
    # Refs MEH-3962: the buyer's orders with this business, this one included
    # (counted as the customers list counts them).
    customer_orders: int | None = None
    # MEH-4769: her orders with this business marked «לא הגיעו» in the last
    # year. The business's own view only.
    customer_no_shows: int | None = None
    # «כרטיסייה ללקוחות»: this customer's card here; None when there is none.
    punch_card: OwnerPunchCardOut | None = None
    # This order filled a card, and its gift was handed over then.
    punch_gift_at: datetime | None = None
    # MEH-3962: the business's payment log on this order, oldest first, and
    # its sum. None on a shape that does not load it.
    payments: list[OrderPaymentOut] | None = None
    paid_agorot: int | None = None
    # MEH-4821: the price less that sum, 0 once marked paid.
    left_to_pay_agorot: int | None = None
    # MEH-3962: «נשאר לכם» — the goods total less what the lines cost the
    # business (services/product_order_margin.py). None when a line has no
    # cost, is a size or weighed, or the final price is not set yet.
    margin: OrderMarginOut | None = None
    # MEH-4572 chunk E: true for the owner, whose decline can mark what ran
    # out «אזל» (DeclineIn); false for staff.
    can_mark_sold_out: bool = False


class OwnerOrderCreatedOut(BusinessOrderOut):
    """MEH-4200: an order the business added. The token is shown once, so
    the business can send the buyer her order page."""

    status_token: str


class BusinessOrdersOut(BaseModel):
    orders: list[BusinessOrderOut]
    total: int


class BusinessCustomerOut(BaseModel):
    """MEH-3561: one customer of the business, grouped by phone."""

    name: str
    phone: str
    order_count: int
    # Refs MEH-3962: what her orders came to, a no-show counted as 0.
    total_agorot: int | None = None
    last_order_at: datetime
    # MEH-4038: the business's private note on this customer.
    note: str | None = None
    # MEH-4769: her orders with this business marked «לא הגיעו» in the last year.
    no_show_count: int = 0


class BusinessCustomersOut(BaseModel):
    customers: list[BusinessCustomerOut]


class OrderHistoryEventOut(BaseModel):
    """«היסטוריית ההזמנה»: one status change of one order."""

    to_status: str
    actor: str
    actor_name: str | None
    at: datetime
    # Set only on a change of the order's lines, whose status stayed.
    edit_note: str | None = None
    # MEH-4035: that change was a later hour, not the products.
    late: bool = False
    # MEH-4467: that change was the one the buyer asked for.
    moved: bool = False


class OrderHistoryOut(BaseModel):
    events: list[OrderHistoryEventOut]


class CustomerMessageOut(BaseModel):
    """«מה הלקוחות מקבלים»: one message as the customer reads it (MEH-4034)."""

    kind: Literal[
        "confirmed",
        "day_before",
        "day_of",  # MEH-4772
        "change_proposed",
        "closed",
        "review_request",
        # MEH-4066: the buyer's «נשלחה» and «closed» emails.
        "received",
        "confirmed_email",
        "closed_email",
        "ready_email",  # MEH-4113
        # MEH-4467: a changed order, and a parcel.
        "late",
        "items_removed",
        "edited",
        "change_answered",
        "shipped",
        "ready",  # MEH-4113
    ]
    channel: Literal["whatsapp", "email"]
    text: str


class CustomerMessagesOut(BaseModel):
    messages: list[CustomerMessageOut]


class ConfirmIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Required when a line was an estimate (weighed goods, a price range).
    final_total_agorot: int | None = Field(default=None, ge=0, le=MAX_MIN_ORDER_AGOROT)
    # MEH-4012: the hour agreed for a day order, on the order's Israel day.
    # Required for one (services/product_order_handover); ignored otherwise.
    handover_from: time | None = None
    handover_to: time | None = None


class PaidIn(BaseModel):
    """MEH-3962: true marks the order paid, false takes the mark back."""

    model_config = ConfigDict(extra="forbid")

    paid: bool


class NoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note: str | None = Field(default=None, max_length=ORDER_NOTE_MAX)

    @field_validator("note")
    @classmethod
    def _collapse(cls, value: str | None) -> str | None:
        return _clean(value)


class DeclineIn(NoteIn):
    """MEH-4572 chunk E: a decline may name what ran out, to be marked «אזל»
    on the site with it (the order's own dishes and add-ons only)."""

    sold_out_product_ids: list[UUID] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    sold_out_option_ids: list[UUID] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES * MAX_LINE_OPTIONS
    )


# MEH-4296: how many orders one bulk move may name. One business day's board
# fits (the board pages open orders by 50); more is a second tap.
BULK_ORDERS_MAX = 50
BULK_ORDERS_DETAIL = f"אפשר לעדכן עד {BULK_ORDERS_MAX} הזמנות בפעם אחת"


class SeenIn(BaseModel):
    """MEH-4858: the pending orders the business's board has on screen."""

    model_config = ConfigDict(extra="forbid")

    order_ids: list[UUID] = Field(min_length=1, max_length=BULK_ORDERS_MAX)

    @field_validator("order_ids", mode="before")
    @classmethod
    def _cap_ids(cls, value: Any) -> Any:
        return cap_list(value, BULK_ORDERS_MAX, BULK_ORDERS_DETAIL)


class SeenOut(BaseModel):
    """How many of them were stamped now (a seen or moved order is not)."""

    seen: int


class BulkActionIn(BaseModel):
    """MEH-4296: «אישור» or «מוכנה» on the orders the business ticked. Each
    order goes through the same move as its own button, one by one."""

    model_config = ConfigDict(extra="forbid")

    action: Literal["confirm", "ready"]
    order_ids: list[UUID] = Field(min_length=1, max_length=BULK_ORDERS_MAX)

    @field_validator("order_ids", mode="before")
    @classmethod
    def _cap_ids(cls, value: Any) -> Any:
        # MEH-3022: the Hebrew sentence before pydantic's English max_length.
        return cap_list(value, BULK_ORDERS_MAX, BULK_ORDERS_DETAIL)


class BulkActionOut(BaseModel):
    """The orders that moved, as the board shows them, and how many of the
    ticked ones were left as they were (a move not open to them now, a price
    to set after weighing, an hour to agree: each needs its own card)."""

    orders: list[BusinessOrderOut]
    skipped: int


class ProposeChangeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slot_start: datetime | None = None
    total_agorot: int | None = Field(default=None, ge=0, le=MAX_MIN_ORDER_AGOROT)
    note: str = Field(..., max_length=ORDER_NOTE_MAX)
    # MEH-4012: a day order's proposal carries the hour (Israel clock) it is
    # confirmed for when the buyer accepts; required for a day order.
    handover_from: time | None = None
    handover_to: time | None = None

    @field_validator("slot_start")
    @classmethod
    def _slot_as_stored(cls, value: datetime | None) -> datetime | None:
        return None if value is None else _utc_second(value)

    @field_validator("note")
    @classmethod
    def _explained(cls, value: str) -> str:
        cleaned = _clean(value) or ""
        if count_letters(cleaned) < _MIN_NOTE_LETTERS:
            raise ValueError(NOTE_DETAIL)
        return cleaned

    @model_validator(mode="after")
    def _something_changes(self) -> "ProposeChangeIn":
        if self.slot_start is None and self.total_agorot is None:
            raise ValueError(PROPOSAL_EMPTY_DETAIL)
        return self


TRACKING_DETAIL = api_error_detail(
    "order_tracking_invalid",
    "כתבו לפחות 4 תווים, רק אותיות באנגלית, ספרות או מקפים",
)


def _tracking_number(value: object) -> object:
    if not isinstance(value, str):
        return value
    number = " ".join(value.split())
    if number and not re.match(TRACKING_NUMBER_PATTERN, number):
        raise coded(TRACKING_DETAIL)
    return number or None


TrackingNumber = Annotated[str | None, BeforeValidator(_tracking_number)]


class HandedIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The four digits the buyer says at the counter. Optional: a delivery has
    # no counter, and a buyer who lost her code is known by name and phone.
    pickup_code: str | None = Field(default=None, pattern=PICKUP_CODE_PATTERN)
    # MEH-4467: a parcel only. None = no number, or not yet.
    tracking_number: TrackingNumber = None


class TrackingIn(BaseModel):
    """MEH-4467: the number of a parcel that already left; None takes it off."""

    model_config = ConfigDict(extra="forbid")

    tracking_number: TrackingNumber
