"""
Module:   rescue
Purpose:  Request/response shapes for the rescue-bags pilot — what a business
          sends to publish a bag, what a buyer sends to reserve one, and what
          the three tables serialize back.
Touches:  No side effects. Pure Pydantic; DB tables rescue_offers /
          rescue_orders / rescue_reviews / rescue_typical_items are owned by
          app/models/models.py.
Does NOT: hold any endpoint, permission check or stock arithmetic — those are
          chunk 2 (backend/app/routers/rescue.py). It also does NOT model
          payment: the 03/11 pilot has none, so no amount or paid_at field
          exists anywhere in this module.
Related:  app/models/models.py (RescueOffer and siblings, the status tuples
          these Literals are built from), backend/alembic/versions/
          20261104_0020_a1c9f3e8d204_meh2644_rescue_bags.py (the CHECKs these
          bounds mirror)
History:  MEH-2644 (creation, chunk 1/4 of the rescue-bags pilot)
"""

from datetime import date as date_type
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, field_validator, model_validator

from app.allergens import normalize_allergens
from app.constants import PICKUP_CODE_DIGITS, PICKUP_CODE_PATTERN  # MEH-4443
from app.limits import MAX_TAG_LIST, TYPICAL_ITEM_MAX
from app.models.models import (
    RESCUE_MAX_QTY_PER_OFFER,
    RESCUE_MAX_QTY_PER_ORDER,
)
from app.schemas.rescue_schedule import MAX_AGOROT
from app.schemas.schemas import (
    _image_url_validator,
    _min_letters_validator,
    reject_emoji,
)
from app.schemas.seen import SeenMixin
from app.services.sanitization import sanitize_text
from app.models.utc_datetime import as_utc

# The wire-level status vocabularies. Spelled as Literals rather than built
# from the model tuples because Pydantic needs them at class-definition time,
# and tests/test_rescue_migration.py asserts the two spellings stay equal — so
# there is one authority (the model tuples) and a guard, not two copies drifting.
RescueOfferStatus = Literal["active", "cancelled"]
# MEH-4421: mirrors RESCUE_REASONS (pinned by tests/test_meh4421_rescue_single_item.py).
RescueReason = Literal["cancelled_order", "leftover", "made_extra"]


# MEH-2679: the rescue tables use naive `DateTime` columns holding UTC (the
# repo convention, utils/clock.py `utc_now`). Serialised as-is they come out
# as "2026-11-05T16:00:00" — no zone — which the generated
# `zod.iso.datetime({offset: true})` rejects (so /rescue showed no bags at
# all) and which `new Date()` reads as Israel local time (two hours early).
# Output: a naive value is UTC, so the JSON carries `Z`. Input: whatever
# offset the caller wrote, the UTC instant (MEH-4443 C3). One owner for both,
# app.models.utc_datetime.as_utc (MEH-3531 step 5).
UtcDatetimeOut = Annotated[datetime, AfterValidator(as_utc)]
UtcDatetimeIn = Annotated[datetime, AfterValidator(as_utc)]


RescueOrderStatus = Literal["reserved", "handed", "no_show", "cancelled"]


class RescueOfferCreate(BaseModel):
    """What a verified business POSTs to publish one day's bags.

    `qty_left` is not accepted: it is initialised to `qty_total` server-side,
    so a client cannot publish an offer that is already half sold. `status` is
    not accepted either — a new offer is always `active`.
    """

    producer_location_id: UUID
    date: date_type
    qty_total: int = Field(ge=1, le=RESCUE_MAX_QTY_PER_OFFER)
    price_agorot: int = Field(ge=0, le=MAX_AGOROT)
    value_min_agorot: int | None = Field(default=None, ge=0, le=MAX_AGOROT)
    value_max_agorot: int | None = Field(default=None, ge=0, le=MAX_AGOROT)
    pickup_start: UtcDatetimeIn
    pickup_end: UtcDatetimeIn
    cancel_until: UtcDatetimeIn
    # MEH-4421: a single item instead of a bag. `product_id` picks one of the
    # business's own products (its regular price becomes the struck price,
    # server-side); `item_name` alone is a free-typed item (no struck price).
    product_id: UUID | None = None
    item_name: str | None = Field(default=None, max_length=200)  # MEH-4443
    item_description: str | None = Field(default=None, max_length=200)
    item_image_url: str | None = Field(default=None, max_length=500)
    reason: RescueReason | None = None

    @field_validator("item_name", "item_description", mode="before")
    @classmethod
    def _clean_item_text(cls, v: object) -> object:
        # MEH-555: free text a buyer reads gets bleach, strip and ≥3 letters.
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        if not isinstance(v, str):
            return v
        return reject_emoji(_min_letters_validator(sanitize_text(v, max_length=200)))

    @field_validator("item_image_url")
    @classmethod
    def _check_item_image(cls, v: str | None) -> str | None:
        return _image_url_validator(v)

    @model_validator(mode="after")
    def _window_order(self) -> "RescueOfferCreate":
        # Mirrors rescue_offers_pickup_window_check so the caller gets a 422
        # naming the field instead of a 500 from a CHECK violation.
        if self.pickup_end <= self.pickup_start:
            raise ValueError("שעת סיום האיסוף חייבת להיות אחרי שעת ההתחלה")
        if self.cancel_until > self.pickup_start:
            raise ValueError("מועד הביטול חייב להיות לפני תחילת האיסוף")
        if (
            self.value_min_agorot is not None
            and self.value_max_agorot is not None
            and self.value_min_agorot > self.value_max_agorot
        ):
            raise ValueError("השווי הנמוך של הסל לא יכול להיות גדול מהשווי הגבוה")
        if (self.item_description or self.item_image_url) and not (
            self.item_name or self.product_id
        ):
            raise ValueError("תיאור ותמונה שייכים לפריט, לא לסל")
        return self


class RescueOfferOut(BaseModel):
    """One offer as the public list and the dashboard both serialize it.

    `qty_left` is the only stock number published: `qty_total` is included so
    the UI can say "נותרו 2 מתוך 6", and nothing here reveals who reserved.
    """

    id: UUID
    producer_location_id: UUID
    date: date_type
    qty_total: int
    qty_left: int
    price_agorot: int
    value_min_agorot: int | None = None
    value_max_agorot: int | None = None
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    cancel_until: UtcDatetimeOut
    status: RescueOfferStatus
    created_at: UtcDatetimeOut
    # MEH-4421: set only for a single item; all None for a bag.
    product_id: UUID | None = None
    item_name: str | None = None
    item_description: str | None = None
    item_image_url: str | None = None
    reason: RescueReason | None = None

    model_config = {"from_attributes": True}


class RescueOrderCreate(BaseModel):
    """What a logged-in buyer POSTs to reserve. `qty` is capped at the pilot's
    two bags per order — the same bound as rescue_orders_qty_check."""

    offer_id: UUID
    qty: int = Field(default=1, ge=1, le=RESCUE_MAX_QTY_PER_ORDER)


class RescueHandedOut(BaseModel):
    """MEH-4461: one reservation, as the business gets it back after a mark.

    The same fields as `RescueOrderOut` minus `user_id`: order staff mark bags
    handed too, and the business sees codes, never who (MEH-1651).
    """

    id: UUID
    offer_id: UUID
    qty: int
    pickup_code: str = Field(
        min_length=PICKUP_CODE_DIGITS,
        max_length=PICKUP_CODE_DIGITS,
        pattern=PICKUP_CODE_PATTERN,
    )
    status: RescueOrderStatus
    handed_at: UtcDatetimeOut | None = None
    cancelled_at: UtcDatetimeOut | None = None
    paid_at: UtcDatetimeOut | None = None
    created_at: UtcDatetimeOut

    model_config = {"from_attributes": True}


class RescueOrderOut(BaseModel):
    """One reservation, as returned to its own buyer.

    `pickup_code` IS included: the buyer has to read it aloud at the counter,
    and chunk 4 renders it at 56px. The business sees the same field for its
    own offers' orders; nobody else can reach either route (chunk 2).
    """

    id: UUID
    offer_id: UUID
    user_id: UUID
    qty: int
    pickup_code: str = Field(
        min_length=PICKUP_CODE_DIGITS,
        max_length=PICKUP_CODE_DIGITS,
        pattern=PICKUP_CODE_PATTERN,
    )
    status: RescueOrderStatus
    handed_at: UtcDatetimeOut | None = None
    cancelled_at: UtcDatetimeOut | None = None
    # MEH-3897: the business marked the prepay received; the buyer's screen
    # then says so instead of showing the pay button.
    paid_at: UtcDatetimeOut | None = None
    created_at: UtcDatetimeOut

    model_config = {"from_attributes": True}


class RescuePaidIn(BaseModel):
    """MEH-3897: the business marks a reservation paid, or undoes a mistaken
    mark (`paid: false`)."""

    paid: bool


class RescueReviewCreate(BaseModel):
    """The buyer's review of a collected bag. Every field but `rating` is
    optional. The form sends the text and one photo only when the rating goes
    public (`RescueMyOrderOut.review_goes_public`)."""

    rating: int = Field(ge=1, le=5)
    contents_tags: list[Annotated[str, Field(max_length=100)]] | None = Field(
        None, max_length=MAX_TAG_LIST
    )
    # What was in the bag, in her words: for the business only, never public.
    contents_text: str | None = Field(default=None, max_length=120)
    photo_url: str | None = Field(default=None, max_length=500)
    # MEH-4242: the same 500 as the review form, so the business review never
    # cuts it; a shorter-than-10 comment stays with the bag (reviews.py).
    comment: str | None = Field(default=None, max_length=500)
    # What the form told her, so a rating promised as private never goes
    # public. Left out: a page from before the field, which promised public.
    public: bool = True
    # The form told her that the business sees the rating, without her name
    # (MEH-4467). Left out: a page from before that text.
    owner_sees: bool = False

    @field_validator("contents_text")
    @classmethod
    def _clean_contents_text(cls, v: str | None) -> str | None:
        return sanitize_text(v or "", max_length=120) or None


class RescueReviewOut(BaseModel):
    id: UUID
    order_id: UUID
    rating: int
    contents_tags: list[str] | None = None
    photo_url: str | None = None
    comment: str | None = None
    created_at: UtcDatetimeOut

    model_config = {"from_attributes": True}


class RescueTypicalItemsIn(SeenMixin):  # MEH-3625
    """«בדרך כלל: …» — the list a business edits once. Bounded so the line
    stays one line on a phone."""

    items: list[Annotated[str, Field(max_length=TYPICAL_ITEM_MAX)]] = Field(
        default_factory=list, max_length=12
    )
    # MEH-2752: the allergens this business declares for its bag. `None` and
    # `[]` both mean "nothing filled" and are stored as NULL — see the
    # validator and backend/app/allergens.py for why [] must never persist.
    allergens: list[str] | None = Field(None, max_length=MAX_TAG_LIST)

    @field_validator("items")
    @classmethod
    def _clean_items(cls, value: list[str]) -> list[str]:
        cleaned = (sanitize_text(v, max_length=TYPICAL_ITEM_MAX) for v in value)
        return [v for v in cleaned if v]

    @field_validator("allergens")
    @classmethod
    def _known_codes_only(cls, value: list[str] | None) -> list[str] | None:
        """Normalise through the shared helper so the bag and the product
        sheet cannot drift on what a valid code is.

        An unknown code raises → 422, rather than being dropped silently: a
        typo that vanishes would leave the business believing it declared an
        allergen it did not.
        """
        try:
            return normalize_allergens(value)
        except ValueError as exc:
            raise ValueError(str(exc)) from exc


class RescueTypicalItemsOut(BaseModel):
    producer_id: UUID
    items: list[str]
    # None means the business declared nothing. The UI must say that in words
    # rather than render an empty list, which would read as "no allergens".
    allergens: list[str] | None = None
    updated_at: UtcDatetimeOut

    model_config = {"from_attributes": True}


class RescueProducerSummary(BaseModel):
    """The business fields the public bag list needs, and no more.

    Deliberately NOT `ProducerListOut`: a bag row shows a name, a photo, a
    town and a pickup point, and nothing on this list should carry the badge
    block or the contact details — serializing them would publish more than
    the screen needs. The public rating is here since MEH-3704, because the
    list sorts by it; it is the same number the business page already shows.
    """

    id: UUID
    name: str
    slug: str | None = None
    city: str | None = None
    image_url: str | None = None
    logo_url: str | None = None  # MEH-3611: shown beside the name
    # The pickup point itself. `address` is only ever filled for a location
    # whose precision is `exact` (the MEH-829 carve-out that lets a full
    # address show while a bag is live); an approximate point cannot host an
    # offer at all, so there is no case where this leaks a fuzzy address.
    location_city: str | None = None
    location_address: str | None = None
    # MEH-3704: the list's «דירוג» sort. None = no reviews yet. Optional, so
    # a row written before this field (a stub, a cached payload) still parses.
    avg_rating: float | None = None
    # The list card's «★ 4.6 (12)» (hasCardRating: from 3 reviews). Default
    # keeps an older payload parsing.
    reviews_count: int = 0
    # The /rescue filter chips. Defaults keep an older payload parsing.
    kosher_verified: bool = False
    vegan_all: bool = False
    category_slug: str | None = None

    model_config = {"from_attributes": True}


class RescueTodayOut(BaseModel):
    """The business's next bag today, in its card on the map (MEH-3824).

    Carried on `ProducerListOut.rescue_today` so the map needs no second
    request. Only today's bags, only ones the list would also show (stock,
    window still open for reserving, pilot town); the earliest pickup wins.
    """

    offer_id: UUID
    location_id: UUID
    price_agorot: int
    value_min_agorot: int | None = None
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    qty_left: int
    # MEH-4421: the item's name when the next offer is a single item.
    item_name: str | None = None


class RescueOfferPublicOut(BaseModel):
    """One row of `GET /rescue/offers` — the offer, who is selling it, what is
    usually in it, and how far away it is.

    `distance_km` is None unless the caller sent lat/lng; chunk 4 renders it
    only when present rather than inventing a zero.
    """

    id: UUID
    date: date_type
    qty_left: int
    qty_total: int
    price_agorot: int
    value_min_agorot: int | None = None
    value_max_agorot: int | None = None
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    cancel_until: UtcDatetimeOut
    producer: RescueProducerSummary
    typical_items: list[str] = Field(default_factory=list)
    # MEH-2752: None = the business declared nothing. Deliberately nullable
    # rather than defaulting to [], so the card can tell "not declared" from
    # "declared none" — the second is a food-safety claim and nobody made it.
    allergens: list[str] | None = None
    # MEH-4821: the rest of what the product declares, for a single item made
    # from the list (allergens.declaration_of); nothing for a bag.
    may_contain: list[str] | None = None
    gluten_detail: str | None = None
    nuts_detail: str | None = None
    no_allergens: bool = False
    distance_km: float | None = None
    # MEH-4421: set only for a single item; all None for a bag.
    item_name: str | None = None
    item_description: str | None = None
    item_image_url: str | None = None
    reason: RescueReason | None = None


class RescueProducerDetail(RescueProducerSummary):
    """The bag page's business block (MEH-3586): the summary plus the public
    business rating, so a buyer can judge who packs the bag. The same two
    numbers the business page shows; a collected bag's rating is counted in
    them since MEH-4242 (RescueReview's docstring).
    """

    # avg_rating and reviews_count come from RescueProducerSummary (MEH-3704).
    # The business's own one-line description, so the page says who it is.
    short_description: str | None = None
    # MEH-3895: the business's own prepay link (Bit / PayBox / its clearing),
    # only when it takes payment before pickup; None = pay at the counter.
    prepay_link: str | None = None
    # Which of the two: the whole price before pickup, or a deposit.
    prepay_timing: Literal["advance", "deposit"] | None = None


class RescueOfferDetailOut(RescueOfferPublicOut):
    """`GET /rescue/offers/{id}` — one of today's bags for its own page.

    `state` is why a bag can or cannot be reserved now; the list omits every
    bag that is not `available`, the page explains it instead. `lat`/`lng`
    are the pickup point (exact precision by construction) for the map.
    """

    state: Literal["available", "sold_out", "cancelled", "ended"]
    producer: RescueProducerDetail
    lat: float | None = None
    lng: float | None = None
    # MEH-3593: «הוראות איסוף» of the bag's pickup point
    # (producer_locations.pickup_note); None = none written.
    pickup_note: str | None = None


class RescueOrderCreatedOut(RescueOrderOut):
    """What a successful reservation returns. Same shape as RescueOrderOut
    plus the two numbers the confirmation screen shows without a second
    request — the price to pay at the counter and when the free cancel ends.
    """

    price_agorot: int
    # MEH-3702: the Israel pickup date, so the screen can say «מחר».
    date: date_type
    cancel_until: UtcDatetimeOut
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut


class RescueMyOrderOut(RescueOrderCreatedOut):
    """One of the caller's own reservations for today, read back (MEH-2680).

    The confirmation lived only in component state, so a reload lost the code
    the buyer must say at the counter, and the review — offered once the order
    is «handed» — could never appear. `reviewed` says whether to offer it.
    """

    reviewed: bool = False
    # MEH-4467: rating this bag writes her public review of the business (she
    # has none yet). The form then takes a text and a photo, and says so.
    review_goes_public: bool = False
    # The business the bag belongs to. The public list drops a sold-out offer,
    # so the buyer of the last bag cannot find her order through `offer_id`
    # alone — the business page matches on this instead.
    producer_id: UUID
    # MEH-2738: the business cancelled the bag, so this reservation went with
    # it. Only a cancelled row can carry True; the page says so in words.
    # Required (no default) so the generated zod adds no default export.
    cancelled_by_business: bool
    # MEH-4467: this reservation's own terms; the business's settings may have
    # changed since. A paid deposit still leaves the balance for pickup.
    prepay_timing: Literal["advance", "deposit"] | None = None
    # She may have paid the business ahead (marked, stored terms or today's
    # link): once it is cancelled the page says whom to ask about the money.
    may_have_paid: bool = False


class RescueHistoryOut(BaseModel):
    """One of the caller's reservations, any day, for «ההזמנות שלי» (MEH-3698).

    No `pickup_code`: the list row links to the bag's page, which shows the
    code on the day. `producer_name` is what the row prints.
    """

    id: UUID
    offer_id: UUID
    qty: int
    status: RescueOrderStatus
    created_at: UtcDatetimeOut
    date: date_type
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    producer_id: UUID
    producer_name: str
    # MEH-4066: the business's first photo, for the row.
    producer_image_url: str | None = None
    cancelled_by_business: bool


class RescueNoShowStateOut(BaseModel):
    """What the admin reset returns, so the operator can see the effect.

    `active_no_shows` is the windowed count the 422 gate actually reads — not
    the lifetime `no_show_count`. After a reset it is 0 by construction, and
    showing both is what makes the reset verifiable rather than hopeful.
    """

    user_id: UUID
    no_show_count: int
    active_no_shows: int
    block_cleared_at: UtcDatetimeOut | None = None
    blocked: bool


class RescueOwnerOrderOut(BaseModel):
    """One of today's reservations, as the business's own dashboard sees it.

    Carries `pickup_code` — the business has to read it back against what the
    buyer says at the counter — and the offer's `pickup_end`, because the
    «לא הגיע» control is only legal after that moment and the dashboard must
    decide that without a second request.

    Deliberately NOT the buyer's name, email or phone: handing over a bag
    needs four digits, and a list of today's customers on a dashboard screen
    is more personal data than the job requires.
    """

    id: UUID
    offer_id: UUID
    # MEH-3702: the Israel pickup date — today's and tomorrow's rows share the list.
    date: date_type
    qty: int
    pickup_code: str
    status: RescueOrderStatus
    handed_at: UtcDatetimeOut | None = None
    cancelled_at: UtcDatetimeOut | None = None
    paid_at: UtcDatetimeOut | None = None  # MEH-3897
    created_at: UtcDatetimeOut
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    # MEH-3897: the business shows buyers a prepay link (MEH-3895), so the
    # row offers «סמן כשולם». Same value on every row of the list.
    prepay: bool = False
    # MEH-4467: this reservation's own terms. On a deposit the mark says the
    # deposit arrived, and the business still collects the balance.
    prepay_timing: Literal["advance", "deposit"] | None = None

    model_config = {"from_attributes": True}


class RescueOwnerOfferOut(BaseModel):
    """One of today's bags as the business's dashboard sees it (MEH-2703).

    `leftover` is what was not collected once the window closed: bags never
    reserved (`qty_left`) plus bags reserved by someone who did not come
    (`no_show` orders). It is 0 until `pickup_end` — before that a bag may
    still be reserved or picked up — and 0 for a cancelled offer, which
    never went on sale. `qty_donated` is the business's own report, capped at
    `leftover` by the API.
    """

    id: UUID
    # Which pickup point the bag is at, so a business with several branches
    # can tell two bags of the same day apart on its dashboard.
    producer_location_id: UUID | None = None
    date: date_type  # MEH-3702
    qty_total: int
    qty_left: int
    status: str
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    leftover: int
    qty_donated: int
    # MEH-4421: so the dashboard can tell the bag from today's items.
    item_name: str | None = None
    reason: RescueReason | None = None


class RescueOwnerHistoryOut(BaseModel):
    """One past bag on the business's «סלים קודמים» list (MEH-4461).

    `reserved` counts reservations that were not cancelled; `handed` and
    `no_show` are the ones the business marked. No buyer identity.
    """

    id: UUID
    producer_location_id: UUID | None = None
    date: date_type
    status: str
    pickup_start: UtcDatetimeOut
    pickup_end: UtcDatetimeOut
    item_name: str | None = None
    qty_total: int
    reserved: int
    handed: int
    no_show: int
    donated: int


class RescueRatingsOut(BaseModel):
    """What buyers said of this business's bags, summed (MEH-4467). Only
    ratings whose buyer was told that the business sees them. No names and no
    dates. `written` is the latest ten texts on what was in the bag. With one rating the sum is that rating, and a business
    that handed over one bag can guess whose: the form says «without your
    name», not that it cannot be guessed."""

    count: int
    average: float | None = None
    counts: dict[str, int]
    contents: dict[str, int]
    written: list[str]


class RescueDonatedIn(BaseModel):
    """How many uncollected bags were given away free. A set, not an
    increment: a second tap with the same number is a no-op, and a mistake is
    corrected by sending the right number."""

    qty: int = Field(ge=0, le=RESCUE_MAX_QTY_PER_OFFER)


class RescueMetricsOut(BaseModel):
    """The pilot's read-only numbers (chunk 5).

    `sell_through` and `no_show_rate` are fractions 0..1, not percentages, so
    the UI decides how to render them and nothing is rounded twice. Both are
    None when their denominator is zero — a pilot with no bags yet has no
    sell-through, and reporting 0% would read as "nothing sold" rather than
    "nothing published".
    """

    days: int
    offers_total: int
    offers_per_day: float
    bags_offered: int
    bags_reserved: int
    sell_through: float | None = None
    orders_total: int
    no_shows: int
    # MEH-2737: out of the reservations that were not cancelled.
    no_show_rate: float | None = None
    # MEH-2737: cancelled reservations (by the buyer or with the bag) and
    # bags the business cancelled. Shown, never part of the two rates.
    orders_cancelled: int
    offers_cancelled: int
    buyers_total: int
    repeat_buyers: int
    # MEH-2703: owner-reported «נמסרו בחינם», summed over the window.
    bags_donated: int = 0


class RescuePilotLocationsOut(BaseModel):
    """MEH-2921: which of the caller's own pickup points sit in a pilot town.

    Ids only — the tab already holds the points themselves (with their town)
    from GET /producers/me/locations, so the town list is never sent.
    """

    location_ids: list[UUID]
