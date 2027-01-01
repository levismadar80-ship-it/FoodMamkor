"""
Module:    schemas/group_buys_requests
Purpose:   Group buys, category requests and business name-change
           requests.
Does NOT:  Decide any of them (routers do).
Split out of schemas/schemas.py (MEH-3270); the code is moved verbatim and
every name is still importable from app.schemas.schemas.
"""

from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal, Self
from uuid import UUID
from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator
from app.allergens import normalize_allergens
from app.limits import MAX_TAG_LIST, SIGNUP_NOTE_MAX
from app.services.sanitization import sanitize_text
from app.models.utc_datetime import as_utc
from app.schemas.schemas import (
    BUSINESS_NAME_MAX,
    SanitizedBusinessNameField,
    SanitizedLabelField,
    SanitizedTitleField,
    _LETTER_REGEX,
    _min_letters_validator,
)

# MEH-4821: named, so scripts/server_lists.py can write it for the site.
GroupBuyStatus = Literal["open", "funded", "cancelled", "fulfilled"]


# --- MEH-52 Group Buys ---
class GroupBuyCommitOut(BaseModel):
    id: UUID
    group_buy_id: UUID
    user_id: UUID
    quantity: int
    # MEH-3735: her own pickup code, shown on the page she joined from.
    pickup_code: str | None = None
    # MEH-4467: what she wrote to the business, back to her alone (`user_commit`).
    note: str | None = None
    # MEH-1651: `phone` removed. The column is no longer written (Expand-
    # Contract — the DROP is post-launch, Sapir-only), so exposing it here
    # would strand a permanently-NULL field in the API contract.
    created_at: datetime

    model_config = {"from_attributes": True}


class GroupBuyPickupLocationOut(BaseModel):
    """MEH-3610: the branch a group buy is picked up from, as public as the
    business made it. An `approximate` branch gives the city only — no street
    and no pin (MEH-829, the product_order_views.pickup_address rule)."""

    id: UUID
    label: str | None = None
    city: str | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None


class PriceTierOut(BaseModel):
    min_units: int
    price: Decimal


class NextTierOut(BaseModel):
    units_needed: int
    price: Decimal


# slk item 2 (MEH-4416): at most 3 tiers, like the plan and Shopiz / MobShop.
PRICE_TIERS_MAX = 3
TIERS_UNITS_ORDER = "בכל מדרגה הכמות צריכה להיות גדולה מזו שלפניה"
TIERS_PRICE_ORDER = "בכל מדרגה המחיר צריך להיות נמוך מהמחיר הקבוצתי ומהמדרגה שלפניה"
TIERS_OVER_MAX_UNITS = "הכמות במדרגה לא יכולה להיות גדולה מהכמות המרבית בקבוצה"
TIERS_TOO_MANY = "אפשר להגדיר עד 3 מדרגות מחיר"
# MEH-4439: the big-buyer price (one quantity + one price, or neither).
BULK_MAX_UNITS = 100  # = the per-order cap of GroupBuyCommitCreate.quantity
BULK_PAIR = "להנחת כמות צריך גם כמות וגם מחיר"
BULK_UNITS_RANGE = (
    "הכמות שמקבלת הנחה צריכה להיות בין 2 ל-100 יחידות, ולא יותר מהכמות המרבית בקבוצה"
)
BULK_PRICE_ORDER = "המחיר בהנחת כמות צריך להיות נמוך מהמחיר הקבוצתי"
# A tier at or below the minimum is always reached once the group is funded,
# so the group price would never apply (plan item 4).
TIERS_FIRST_ABOVE_MIN = "הכמות במדרגה הראשונה צריכה להיות גדולה ממספר המשתתפים המינימלי"


# A cap below the goal: the group could never reach it, and the daily job would
# cancel it for whoever joined. The first is the settings form's own sentence
# (routers/group_buy_capacity._set_max_participants).
MAX_BELOW_TARGET = "המקסימום לא יכול להיות קטן מהיעד ({min_participants} משתתפים)"
MAX_UNITS_BELOW_TARGET = (
    "מקסימום היחידות לא יכול להיות קטן ממספר המשתתפים שביעד ({min_participants})"
)


class PriceTierIn(BaseModel):
    # The floor is checked in GroupBuyCreate (above min_participants, which is
    # at least 2), so the message is Hebrew; 1 is only a sanity floor here.
    min_units: int = Field(..., ge=1, le=100000)
    price: Decimal = Field(..., gt=0, max_digits=10, decimal_places=2)


class GroupBuyOut(BaseModel):
    id: UUID
    producer_id: UUID
    producer_name: str | None = None
    producer_image_url: str | None = None  # MEH-2544: business's first photo, read-only
    title: str
    description: str | None = None
    product_name: str
    unit: str | None = None
    price_per_unit_regular: Decimal
    price_per_unit_group: Decimal
    min_participants: int
    max_participants: int | None = None
    deadline: datetime
    city: str | None = None
    fulfillment_note: str | None = None
    # MEH-2621: pickup and delivery as two answers. Rows created before this
    # carry only fulfillment_note; new rows carry one or both of these.
    pickup_note: str | None = None
    delivery_note: str | None = None
    status: str
    commits_count: int = 0  # joins on the site
    # MEH-4802: people the business wrote down who joined off the site. They
    # count toward min_participants and max_participants; the page says how
    # many they are (Sapir 24/12).
    outside_participants: int = 0
    # MEH-4802: the units they asked for. Only on the business's own list, like
    # units_total; null on every public reader (units_left already counts them).
    outside_units: int | None = None
    # MEH-3254 (grill retro D7): total units the participants asked for — a
    # number, never a roster (MEH-1651). Filled only on the business's own list
    # (GET /producers/me/group-buys); null on every public reader.
    units_total: int | None = None
    # MEH-3592: a cap in units, whether the business stopped joins, and the
    # units still free under the cap (null when there is no cap).
    max_units: int | None = None
    joins_closed: bool = False
    units_left: int | None = None
    # MEH-3597: the pickup window (naive UTC), or null.
    pickup_starts_at: datetime | None = None
    pickup_ends_at: datetime | None = None
    # MEH-3610: what the business declares (null = nothing declared — the page
    # says so in words), and the branch people pick up from.
    allergens: list[str] | None = None
    pickup_location: GroupBuyPickupLocationOut | None = None
    created_at: datetime
    # slk item 2 (MEH-4416): price tiers by units. `current_unit_price` is what
    # a unit costs now (the frozen price once set), `next_tier` how many more
    # units unlock the next price, and `payment_open` whether the page may
    # show the business's payment link (with tiers: only after the freeze).
    # current_unit_price is the tier price by units already committed, also
    # on a group that has not reached its minimum yet.
    price_tiers: list[PriceTierOut] | None = None
    final_price_per_unit: Decimal | None = None
    # MEH-4439: the big-buyer price; hidden (None) when the group's unit cap
    # was lowered below its minimum, since no order can reach it then.
    bulk_min_units: int | None = None
    bulk_price_per_unit: Decimal | None = None
    current_unit_price: Decimal | None = None
    next_tier: NextTierOut | None = None
    payment_open: bool = False

    model_config = {"from_attributes": True}


class GroupBuyDetail(GroupBuyOut):
    """Full detail — includes whether the current user has committed."""

    user_committed: bool = False
    user_commit: GroupBuyCommitOut | None = None
    # A cancelled group she may have paid ahead for: the page says whom to ask.
    refund_note: bool = False
    # MEH-3592: she is on this group's waitlist.
    user_waitlisted: bool = False


class GroupBuyCreate(BaseModel):
    # MEH-1626 chunk 1: title carried only a length constraint — no bleach, no
    # letter floor — while sibling Create schemas (HomeProduct/Experience/Recipe)
    # all carry both. group_buys.py:202-203 persists both fields verbatim.
    title: SanitizedTitleField = Field(..., min_length=2, max_length=200)
    description: str | None = Field(None, max_length=10000)
    # MEH-1626 chunk 3: surfaced by the family-based guard, NOT by the
    # asymmetry scan — both siblings were equally unvalidated, so the pair
    # looked symmetric and was invisible to a comparison-based check.
    product_name: SanitizedLabelField = Field(..., min_length=1, max_length=200)
    unit: str | None = Field(None, max_length=50)
    price_per_unit_regular: Decimal = Field(..., gt=0)
    price_per_unit_group: Decimal = Field(..., gt=0)
    min_participants: int = Field(..., ge=2)
    max_participants: int | None = Field(None, ge=2)
    max_units: int | None = Field(None, ge=1, le=100000)  # MEH-3592
    deadline: datetime
    city: str | None = Field(None, max_length=100)
    # MEH-1457: free-text "מתי ואיך מקבלים" (OFN "Ready for").
    # MEH-2453: a participant from another city reads it before she joins;
    # without it she cannot tell whether the product reaches her.
    # MEH-2621: split into two answers, pickup and delivery (Shopify / Local
    # Line ask the seller about each separately). At least ONE of the three
    # is required (_require_pickup_or_delivery). fulfillment_note stays
    # accepted so the pre-split dashboard form keeps working until it moves
    # to the two fields (Expand-Contract, ADR-007).
    fulfillment_note: str | None = Field(None, max_length=1000)
    pickup_note: str | None = Field(None, max_length=1000)
    delivery_note: str | None = Field(None, max_length=1000)
    # MEH-3597: an optional pickup window. Both or neither; end after start.
    pickup_starts_at: datetime | None = None
    pickup_ends_at: datetime | None = None
    # MEH-3610: allergens (as a rescue bag) and the pickup branch. The router
    # checks the branch is this business's own.
    allergens: list[str] | None = Field(None, max_length=MAX_TAG_LIST)
    pickup_location_id: UUID | None = None
    # slk item 2 (MEH-4416): optional lower prices by committed units. Set on
    # create only (no route edits them), so they can never move after a join.
    # The count is checked in _price_tiers_in_order (Hebrew 422); the bound
    # here only stops a huge list before validation.
    price_tiers: list[PriceTierIn] | None = Field(None, max_length=20)
    # MEH-4439: a lower price for one order of at least bulk_min_units. Set on
    # create only, like the tiers. Checked in _bulk_price_whole (Hebrew 422).
    bulk_min_units: int | None = None
    bulk_price_per_unit: Decimal | None = Field(
        None, gt=0, max_digits=10, decimal_places=2
    )

    @field_validator("allergens")
    @classmethod
    def _known_allergens_only(cls, v: list[str] | None) -> list[str] | None:
        return _known_allergens(v)

    @field_validator("pickup_starts_at", "pickup_ends_at")
    @classmethod
    def _pickup_to_naive_utc(cls, v: datetime | None) -> datetime | None:
        return _utc_or_none(v)

    @model_validator(mode="after")
    def _goal_within_the_caps(self) -> Self:
        goal = self.min_participants
        if self.max_participants is not None and self.max_participants < goal:
            raise ValueError(MAX_BELOW_TARGET.format(min_participants=goal))
        # Each participant takes at least one unit.
        if self.max_units is not None and self.max_units < goal:
            raise ValueError(MAX_UNITS_BELOW_TARGET.format(min_participants=goal))
        return self

    @model_validator(mode="after")
    def _price_tiers_in_order(self) -> Self:
        tiers = self.price_tiers or []
        if not tiers:
            self.price_tiers = None
            return self
        if len(tiers) > PRICE_TIERS_MAX:
            raise ValueError(TIERS_TOO_MANY)
        if tiers[0].min_units <= self.min_participants:
            raise ValueError(TIERS_FIRST_ABOVE_MIN)
        prev_units, prev_price = 0, self.price_per_unit_group
        for t in tiers:
            if t.min_units <= prev_units:
                raise ValueError(TIERS_UNITS_ORDER)
            if t.price >= prev_price:
                raise ValueError(TIERS_PRICE_ORDER)
            if self.max_units is not None and t.min_units > self.max_units:
                raise ValueError(TIERS_OVER_MAX_UNITS)
            prev_units, prev_price = t.min_units, t.price
        return self

    @model_validator(mode="after")
    def _bulk_price_whole(self) -> Self:
        units, price = self.bulk_min_units, self.bulk_price_per_unit
        if units is None and price is None:
            return self
        if units is None or price is None:
            raise ValueError(BULK_PAIR)
        cap = (
            BULK_MAX_UNITS
            if self.max_units is None
            else min(BULK_MAX_UNITS, self.max_units)
        )
        if units < 2 or units > cap:
            raise ValueError(BULK_UNITS_RANGE)
        # Compare at the stored precision (NUMERIC(10,2)): 90.004 is stored
        # as 90.00, and the DB CHECK would then refuse a bulk price of 90.00
        # with a 500 instead of this 422 (rule-5a review).
        group = self.price_per_unit_group.quantize(Decimal("0.01"), ROUND_HALF_UP)
        if price >= group:
            raise ValueError(BULK_PRICE_ORDER)
        return self

    @model_validator(mode="after")
    def _pickup_window_whole(self) -> Self:
        _check_pickup_window(self.pickup_starts_at, self.pickup_ends_at)
        # MEH-3597 review: pickup comes once joining has closed.
        if self.pickup_starts_at is not None and self.pickup_starts_at < self.deadline:
            raise ValueError(PICKUP_BEFORE_DEADLINE)
        return self

    # MEH-1626 chunk 1: description gets the same bleach every other
    # description field in this module has (EventCreate:2528, HomeProductCreate,
    # ProducerRegister). Left as a plain validator rather than a 6th domain type
    # — the over-engineering guard caps this chunk at 5 types, and description
    # differs only by max_length across schemas.
    @field_validator("description")
    @classmethod
    def _sanitize_description(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=2000)

    @field_validator("fulfillment_note", "pickup_note", "delivery_note")
    @classmethod
    def _clean_fulfillment_text(cls, v: str | None, info: ValidationInfo) -> str | None:
        # Blank means "not given" — the model validator below decides whether
        # that is allowed. Given but with no real words ("." / "כן"): the
        # MEH-555 letter floor, with the field's own message.
        if v is None:
            return None
        v = v.strip()
        if not v:
            return None
        if len(_LETTER_REGEX.sub("", v)) < 3:
            if info.field_name == "fulfillment_note":
                raise ValueError("יש לכתוב מתי ואיך מקבלים את המוצרים")
            raise ValueError("יש למלא איסוף או משלוח")
        return v

    @model_validator(mode="after")
    def _require_pickup_or_delivery(self) -> Self:
        # MEH-2621: copy approved by Sapir 30/10.
        if not (self.pickup_note or self.delivery_note or self.fulfillment_note):
            raise ValueError("יש למלא איסוף או משלוח")
        return self

    @field_validator("deadline")
    @classmethod
    def _normalize_deadline_to_naive_utc(cls, v: datetime) -> datetime:
        # MEH-1454: the dashboard form sends `new Date(...).toISOString()` — an
        # aware ISO string with a trailing 'Z'. The DB column and every
        # `utc_now()` comparison in group_buys.py are naive UTC, so an
        # aware value made `data.deadline <= utc_now()` raise
        # `TypeError: can't compare offset-naive and offset-aware datetimes`
        # → 500 on real creates. Normalize aware → naive UTC at the boundary so
        # DB storage and comparisons stay in one (naive-UTC) world.
        # MEH-4443 C3: the one world is now aware UTC (utc_now() is aware and
        # the column reads back aware), so a naive value is taken as UTC.
        return as_utc(v)


# MEH-3597: a pickup window longer than this is not a window.
PICKUP_WINDOW_MAX = timedelta(days=7)


def _utc_or_none(v: datetime | None) -> datetime | None:
    """Aware UTC, the one world of `deadline` (MEH-1454; aware since MEH-4443 C3)."""
    if v is None:
        return None
    try:
        return as_utc(v)
    except OverflowError as exc:  # year 9999 + an offset: 422, not 500
        raise ValueError("התאריך מחוץ לטווח") from exc


PICKUP_BEFORE_DEADLINE = "האיסוף צריך להתחיל אחרי המועד האחרון להצטרפות"
# MEH-3735: a window that already ended would open «לא הגיע» at once.
PICKUP_ALREADY_ENDED = "אי אפשר לקבוע זמן איסוף שכבר עבר."


def _known_allergens(value: list[str] | None) -> list[str] | None:
    """MEH-3610: the bag's rule (schemas/rescue.RescueTypicalItemsIn) — one
    helper decides a valid code, an unknown one is a 422, [] becomes None."""
    return normalize_allergens(value)


def _check_pickup_window(start: datetime | None, end: datetime | None) -> None:
    if (start is None) != (end is None):
        raise ValueError("יש למלא גם את תחילת האיסוף וגם את סופו")
    if start is not None and end is not None:
        if end <= start:
            raise ValueError("סוף האיסוף צריך להיות אחרי תחילתו")
        if end - start > PICKUP_WINDOW_MAX:
            raise ValueError("חלון האיסוף יכול להיות עד שבוע")


class GroupBuyCommitRequest(BaseModel):
    quantity: int = Field(1, ge=1, le=100)
    # MEH-1651: `phone` removed. MEH-1626 chunk 1 had added a PhoneNumberField
    # validator here on the premise that the number was "used to contact the
    # participant" — it never was: nothing in the repo ever read the column.
    # MEH-1626's intent (no silently broken WhatsApp link) is served better by
    # not collecting the number than by validating one nobody dials. Amendment
    # 13 also bars collecting a field that serves no purpose.
    # MEH-4467: an allergy, an hour she cannot come. Only the business and she read it.
    note: str | None = Field(None, max_length=SIGNUP_NOTE_MAX)

    @field_validator("note")
    @classmethod
    def _clean_note(cls, v: str | None) -> str | None:
        return sanitize_text(v or "", max_length=SIGNUP_NOTE_MAX) or None


class GroupBuyQuantityUpdate(BaseModel):
    """MEH-3592: a participant changes her quantity until the deadline
    (Kickstarter lets a backer change a pledge until the campaign ends)."""

    quantity: int = Field(..., ge=1, le=100)


class GroupBuyWaitlistRequest(BaseModel):
    """MEH-3592: join the waitlist of a full group buy, with the quantity she
    would take."""

    quantity: int = Field(1, ge=1, le=100)


class GroupBuySettingsUpdate(BaseModel):
    """MEH-3592: the business changes its caps or stops / reopens joins. A
    field left out is unchanged; an explicit null clears a cap."""

    max_participants: int | None = Field(None, ge=2)
    max_units: int | None = Field(None, ge=1, le=100000)
    # MEH-4802: people and units taken off the site; null = unchanged.
    outside_participants: int | None = Field(None, ge=0, le=10000)
    outside_units: int | None = Field(None, ge=0, le=100000)
    joins_open: bool | None = None
    # MEH-3597: set or change the pickup window while the group runs; both
    # sent together, or both null to clear it.
    pickup_starts_at: datetime | None = None
    pickup_ends_at: datetime | None = None
    # MEH-3610: change the allergens or the branch while the group runs; an
    # explicit null clears either.
    allergens: list[str] | None = Field(None, max_length=MAX_TAG_LIST)
    pickup_location_id: UUID | None = None

    @field_validator("allergens")
    @classmethod
    def _known_allergens_only(cls, v: list[str] | None) -> list[str] | None:
        return _known_allergens(v)

    @field_validator("pickup_starts_at", "pickup_ends_at")
    @classmethod
    def _pickup_to_naive_utc(cls, v: datetime | None) -> datetime | None:
        return _utc_or_none(v)

    @model_validator(mode="after")
    def _pickup_window_whole(self) -> Self:
        sent = self.model_fields_set & {"pickup_starts_at", "pickup_ends_at"}
        if sent and len(sent) == 1:
            raise ValueError("יש למלא גם את תחילת האיסוף וגם את סופו")
        _check_pickup_window(self.pickup_starts_at, self.pickup_ends_at)
        return self


# MEH-2436: the owner's status change. The four values are the whole domain of
# GroupBuy.status; which of them a caller may move to is decided in the router.
class GroupBuyStatusUpdate(BaseModel):
    status: GroupBuyStatus
    # MEH-2489: the status the dashboard showed when the owner pressed the
    # button. Optional, so a caller that omits it behaves exactly as before;
    # when sent and the row has moved on (a last participant joined, open →
    # funded), the router refuses with 409 instead of acting on a state she
    # never saw.
    expected_status: GroupBuyStatus | None = None


class GroupBuyStatusOut(BaseModel):
    detail: str
    status: GroupBuyStatus


# MEH-141: category request flow
class CategoryRequestCreate(BaseModel):
    requested_name: str = Field(..., min_length=1, max_length=100)
    examples: str | None = Field(None, max_length=300)
    producer_id: UUID | None = None

    @field_validator("requested_name")
    @classmethod
    def _validate_letters(cls, v: str) -> str:
        return _min_letters_validator(v)


class CategoryRequestOut(BaseModel):
    id: UUID
    requested_name: str
    examples: str | None = None
    producer_id: UUID | None = None
    status: str
    admin_notes: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None

    model_config = {"from_attributes": True}


class CategoryRequestUpdate(BaseModel):
    status: str = Field(..., pattern="^(pending|approved|rejected|merged)$")
    admin_notes: str | None = None

    # MEH-1626 chunk 2: parity with ProducerAdminCreate._sanitize_admin_notes
    # (schemas.py:1077), which already bleaches the same column on the sibling
    # write path. Persisted at category_requests.py:118. Inline rather than a
    # domain type — it is the only field needing this exact rule.
    @field_validator("admin_notes")
    @classmethod
    def _sanitize_admin_notes(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=1000)


# --- Producer name-change request (MEH-1872) ---
# The owner-writable path for `name` that MEH-1851 removed. Shapes mirror
# CategoryRequest* directly above — same status/admin_notes/reviewed_at triple.


class ProducerNameChangeRequestCreate(BaseModel):
    # Same bounds as ProducerAdminCreate.name, so a request can never encode a name
    # the producers table would reject on approval. The same cleaning too: since
    # 30/12/2026 the name can go live with no person reading it first.
    requested_name: SanitizedBusinessNameField = Field(
        ..., min_length=2, max_length=BUSINESS_NAME_MAX
    )
    reason: str | None = Field(None, max_length=500)

    @field_validator("reason")
    @classmethod
    def _sanitize_reason(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=500)


class ProducerNameChangeRequestOwnerOut(BaseModel):
    """What the business owner reads: no admin note."""

    id: UUID
    producer_id: UUID
    current_name: str
    requested_name: str
    reason: str | None = None
    status: str
    created_at: datetime
    reviewed_at: datetime | None = None

    model_config = {"from_attributes": True}


class NameTakenByOut(BaseModel):
    """A business whose name is the requested one, or close to it."""

    id: UUID
    name: str
    status: str
    same: bool  # True: the same name, False: a similar one


class ProducerNameChangeRequestOut(ProducerNameChangeRequestOwnerOut):
    admin_notes: str | None = None
    # Of a waiting request only, the same name first.
    taken_by: list[NameTakenByOut] = Field(default_factory=list)


class ProducerNameChangeRequestUpdate(BaseModel):
    # No "merged" here — unlike a category, a name request has no third
    # disposition. Narrower on purpose rather than copied wholesale.
    status: str = Field(..., pattern="^(approved|rejected)$")
    # MEH-4467: written for the business, which reads it in the email about a
    # rejection. Stored as the row's `admin_notes` (MEH-4856: no other writer).
    reason_for_business: str | None = Field(None, max_length=300)

    @field_validator("reason_for_business")
    @classmethod
    def _sanitize_reason_for_business(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=300)
