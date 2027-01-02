"""
Module:    schemas/experiences
Purpose:   Workshops (experiences) and their registrations.
Does NOT:  Describe events (events.py).
Split out of schemas/schemas.py (MEH-3270); the code is moved verbatim and
every name is still importable from app.schemas.schemas.
"""

import datetime as _dt
from datetime import date, datetime, time
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID
from pydantic import AfterValidator, BaseModel, EmailStr, Field, field_validator
from pydantic import model_validator  # MEH-4019
from pydantic_core import PydanticCustomError
from app.allergens import normalize_allergens
from app.limits import MAX_TAG_LIST, SIGNUP_NOTE_MAX
from app.services.sanitization import sanitize_text
from app.validation_messages import invalid_value
from app.services.price_on_request import refuse_negative_price  # MEH-4423
from app.schemas.events import naive_wall_clock  # MEH-4467
from app.schemas.seen import SeenMixin  # MEH-3625
from app.schemas.schemas import (
    _LETTER_REGEX,
    _image_url_validator,
    _min_letters_validator,
    reject_emoji,
    _normalize_contact_email,
    _phone_validator,
    _url_scheme_validator,
)

# MEH-4821: named, so scripts/server_lists.py can write it for the site.
SignupStatus = Literal["registered", "waitlisted", "interested"]


# --- Experiences (community-submitted workshops) ---
# MEH-2602: the wire values the forms send (frontend/lib/event-categories.js
# EXPERIENCE_CATEGORIES, generated from the table below) — the same Hebrew-enum shape as app/constants.py
# EVENT_CATEGORY_KEYS. Unchecked, the API stored «workshop» verbatim and the
# experience page printed that raw word (staging sweep 29/10).
#
# The English filter keys (messages events.experience_categories) a client
# may still send, and that rows saved before this check may hold — mapped, so
# an owner re-saving such a row is not refused for a value she never chose.
# The same table, in this order, is the form's options and the filter chips:
# the frontend reads it from frontend/lib/server-constants.json (03/12/2026).
# DO NOT add a second English alias for a value already here: the site would
# show two chips for it (frontend/__tests__/ServerCodesHaveCopy.test.js fails).
_EXPERIENCE_CATEGORY_KEYS = {
    "cooking": "בישול",
    "nutrition": "תזונה",
    "food_tour": "סיור אוכל",
    "agriculture": "חקלאות",
    "tasting": "טעימות",
    "workshop": "סדנה",
    "other": "אחר",
}
EXPERIENCE_CATEGORIES = frozenset(_EXPERIENCE_CATEGORY_KEYS.values())


def _experience_category(value: str | None) -> str | None:
    if value is None:
        return None
    value = _EXPERIENCE_CATEGORY_KEYS.get(value, value)
    if value not in EXPERIENCE_CATEGORIES:
        raise ValueError("קטגוריה לא תקינה")
    return value


# sanitize_text cuts a longer text without a word, so the form stops at the same
# place (scripts/shared_constants.py, MEH-4467).
EXPERIENCE_DESCRIPTION_MAX = 5000
EXPERIENCE_REQUIREMENTS_MAX = 1000

# --- MEH-2763: «איך נרשמים?» + on-site registrations ---
RegistrationMethod = Literal["site_form", "whatsapp", "phone", "external_url"]


class RegistrationCreate(BaseModel):
    """The on-site sign-up form: name, phone and email, all required, no
    account (approved 6/11)."""

    name: Annotated[str, AfterValidator(reject_emoji)] = Field(  # MEH-3671
        ..., min_length=1, max_length=100
    )
    phone: str = Field(..., min_length=1, max_length=20)
    email: EmailStr = Field(..., max_length=200)
    # MEH-3314: the visitor chose «רשימת המתנה» on a full item. Ignored when a
    # spot is free by the time she submits — then she is simply registered.
    waitlist: bool = False
    # MEH-3315: «כמה אנשים» — the places this sign-up takes.
    party_size: int = Field(1, ge=1, le=10)
    # MEH-3441: the date of a recurring workshop with dates. Required there
    # (422 «בחרו מועד.»), ignored everywhere else.
    session_date: date | None = None
    session_time: time | None = None
    # MEH-4467: an allergy, a child who comes along. Only the business reads it.
    note: str | None = Field(None, max_length=SIGNUP_NOTE_MAX)
    # MEH-4821: the token of the link in her own waitlist email. It says the
    # sign-up is hers, also from a new phone. A wrong one is no error: an error
    # would tell a stranger that the address is on the list.
    link_token: str | None = Field(None, max_length=64)

    @field_validator("note")
    @classmethod
    def _clean_note(cls, v: str | None) -> str | None:
        return sanitize_text(v or "", max_length=SIGNUP_NOTE_MAX) or None

    @field_validator("name")
    @classmethod
    def _clean_name(cls, v: str) -> str:
        cleaned = (sanitize_text(v, max_length=100) or "").strip()
        # MEH-555 pattern, but 2 letters, not 3: a name is the one free-text
        # field where real two-letter values are common («טל», «Li»).
        # _min_letters_validator's message names 3, so it is not reused here.
        if len(_LETTER_REGEX.sub("", cleaned)) < 2:
            raise ValueError("שדה זה חייב להכיל לפחות 2 אותיות")
        return cleaned

    @field_validator("phone")
    @classmethod
    def _clean_phone(cls, v: str) -> str:
        cleaned = _phone_validator(v)
        if cleaned is None:
            raise ValueError("מספר טלפון לא תקין")
        return cleaned

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, v: Any) -> Any:
        if v is not None and not isinstance(v, str):
            return v  # not text: the field's own type refuses it with a 422
        cleaned = _normalize_contact_email(v)
        if cleaned is None:
            raise ValueError("כתובת מייל לא תקינה")
        return cleaned.lower()


class RegistrationCreatedOut(BaseModel):
    """What the visitor gets back. Deliberately nothing she did not type, and
    not the cancel token — that goes to her inbox only."""

    # MEH-3314: "waitlisted" only when she asked for the waitlist and the item
    # was full — decided by capacity alone, so it reveals nothing about others.
    # MEH-4019: "interested" on a workshop «בתיאום מראש» with no date yet —
    # every sign-up there gets it, so it reveals nothing about others either.
    status: SignupStatus = "registered"


class RegistrationOwnerOut(BaseModel):
    """One row of the owner's list (owner / admin only)."""

    id: UUID
    name: str
    phone: str
    email: str
    status: str
    created_at: datetime
    cancelled_at: datetime | None = None
    party_size: int = 1  # MEH-3315
    attendance: Literal["attended", "no_show"] | None = None  # MEH-3315
    session_date: date | None = None  # MEH-3441: NULL = no date
    session_time: time | None = None
    note: str | None = None  # MEH-4467: what the visitor wrote to the business

    model_config = {"from_attributes": True}


class RegistrationAttendanceIn(BaseModel):
    """MEH-3315: the owner marks whether the party came; null clears it."""

    attendance: Literal["attended", "no_show"] | None


class RegistrationCancelInfoOut(BaseModel):
    """GET by cancel token — enough for the cancel page to say what it is."""

    kind: Literal["event", "experience"]
    item_id: UUID
    title: str
    event_date: date
    status: str
    # MEH-4467: she is on the waitlist and was already sent «a spot opened»,
    # which is sent once. The page must not promise that email again.
    waitlist_offered: bool = False
    # MEH-4821: she just cancelled a place that costs money: whom to ask about
    # it, as her email says. None when there is nothing to return.
    refund_from: str | None = None


class ExperienceSessionIn(BaseModel):
    """MEH-3441: one date of a recurring workshop, as the owner's form sends
    it. Uniqueness, the future and the cap of 12 are checked on save
    (services/experience_sessions.normalise), against what is stored."""

    # _dt.*: a field named after its type would shadow it in the class body.
    date: _dt.date
    time: _dt.time
    # The owner's own count of people who signed up off the site for this
    # date — like Experience.participants_count, for one date.
    participants_count: int = Field(0, ge=0, le=500)


class ExperienceSessionOut(BaseModel):
    """MEH-3441: a date the page offers, with its places left (None = no cap)."""

    date: _dt.date
    time: str  # "HH:MM"
    # The owner's off-site tally for this date (public, like the workshop's
    # own participants_count) — the owner's form edits it.
    participants_count: int
    spots_left: int | None
    # MEH-3447: people a removal of this date would cancel (signed up or
    # waiting) — the owner's form asks first. Owner / admin only; None to
    # everyone else.
    registered: int | None


class CourseMeetingIn(BaseModel):
    """MEH-3898: one meeting of a course, as the owner's form sends it. The
    future, uniqueness and 2..20 are checked on save
    (services/course_meetings.normalise_meetings)."""

    date: _dt.date
    time: _dt.time


class CourseMeetingOut(BaseModel):
    """MEH-3898: one meeting of a course, as the page shows it."""

    date: _dt.date
    time: str  # "HH:MM"


class ExperienceCreate(BaseModel):
    title: str = Field(..., min_length=4, max_length=300)
    description: str = Field(..., min_length=20)
    image_url: str | None = None
    category: str | None = None

    # MEH-4423: a negative price reached the price/flag CHECK as a 500.
    @field_validator("price_per_person")
    @classmethod
    def _non_negative_price(cls, v: Decimal | None) -> Decimal | None:
        return refuse_negative_price(v)

    # MEH-4467: "15:00+02:00" is a 500 on the first comparison, as in events.py.
    @field_validator("event_time")
    @classmethod
    def _strip_time_offset(cls, v: time | None) -> time | None:
        return naive_wall_clock(v)

    @field_validator("category")
    @classmethod
    def _check_category(cls, v: str | None) -> str | None:
        return _experience_category(v)

    # MEH-4019: required unless by_arrangement (checked below); the API sets
    # a placeholder date for a workshop «בתיאום מראש».
    event_date: date | None = None
    event_time: time | None = None
    by_arrangement: bool = False
    duration_minutes: int | None = Field(None, ge=15, le=1440)
    # MEH-2013: no default. "סוג מיקום *" is labelled required and the pills
    # now render unselected, so the choice must come from the submitter — a
    # default silently framed every experience as "בבית פרטי". `home` still
    # drives the coordinate-hiding branch in experiences.py:309, which is
    # exactly why it must not be assumed.
    location_type: str = Field(..., pattern="^(home|public)$")
    # MEH-2013: `city *` promised required and enforced nowhere, so a
    # city-less experience never surfaced in the /experiences city filter —
    # it vanished from the main discovery axis with no error. max_length
    # mirrors Experience.city = Column(String(100)) (models.py:1365).
    # REUSES: schemas.py:1016 — the city Field shape used across the app.
    city: str = Field(..., min_length=1, max_length=100)
    address: str | None = None
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)
    max_participants: int | None = Field(None, ge=1, le=500)
    # MEH-2665: optional minimum to run it; ≤ max is checked in the router.
    min_participants: int | None = Field(None, ge=1, le=500)
    price_per_person: Decimal | None = None  # NULL / 0 = free
    # MEH-4423: «מחיר בפנייה» — the API then stores no price (never «חינם»).
    price_on_request: bool = False
    requirements: str | None = None
    included: str | None = Field(
        None, max_length=1000
    )  # MEH-4467: what the price covers
    allergens: list[str] | None = Field(None, max_length=MAX_TAG_LIST)
    is_recurring: bool = False
    recurring_schedule: str | None = Field(None, max_length=1000)
    # MEH-3441: a recurring workshop's dates. max_length bounds the body
    # (MEH-3022); the rule of 12 upcoming is checked against what is stored.
    sessions: list[ExperienceSessionIn] | None = Field(None, max_length=24)
    # MEH-3898: a course's meetings (one sign-up for all). max_length bounds
    # the body (MEH-3022); 2..20 and the future are checked on save.
    course_meetings: list[CourseMeetingIn] | None = Field(None, max_length=40)
    # MEH-2763: «איך נרשמים?» — the router checks the method's prerequisite
    # (a mobile for whatsapp, a phone for phone, a URL for external_url).
    registration_method: RegistrationMethod = "site_form"
    registration_url: str | None = Field(None, max_length=500)  # column is 500

    @field_validator("registration_url")
    @classmethod
    def _validate_registration_url(cls, v: str | None) -> str | None:
        return _url_scheme_validator(v)

    @field_validator("title")
    @classmethod
    def _sanitize_title(cls, v: str) -> str | str | None:
        return reject_emoji(sanitize_text(v, max_length=300))

    @field_validator("title")
    @classmethod
    def _validate_title_letters(cls, v: str) -> str:
        return _min_letters_validator(v)

    @field_validator("description")
    @classmethod
    def _sanitize_description(cls, v: str) -> str | str | None:
        return sanitize_text(v, max_length=EXPERIENCE_DESCRIPTION_MAX)

    @field_validator("requirements", "included")
    @classmethod
    def _sanitize_requirements(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=EXPERIENCE_REQUIREMENTS_MAX)

    @field_validator("allergens")
    @classmethod
    def _known_allergens_only(cls, v: list[str] | None) -> list[str] | None:
        return normalize_allergens(v)

    @field_validator("address")
    @classmethod
    def _sanitize_address(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=300)

    # MEH-2013: min_length=1 alone accepts "   ", which is city-less by every
    # meaning that matters — the /experiences city filter would still never
    # match it. Strip first, then require something left.
    @field_validator("city")
    @classmethod
    def _require_city(cls, v: str) -> str:
        stripped = (v or "").strip()
        if not stripped:
            raise ValueError("חובה לבחור עיר")
        return stripped

    # MEH-1222: reject malformed image URLs at the write boundary.
    @field_validator("image_url")
    @classmethod
    def _validate_image_url(cls, v: str | None) -> str | None:
        return _image_url_validator(v)

    # MEH-4019: the same "Field required" a missing date always got — only a
    # workshop «בתיאום מראש» may leave it out.
    @model_validator(mode="after")
    def _date_unless_by_arrangement(self) -> "ExperienceCreate":
        if self.event_date is None and not self.by_arrangement:
            raise PydanticCustomError("missing", "Field required")
        return self


class ExperienceUpdate(SeenMixin):
    title: str | None = Field(None, min_length=4, max_length=300)
    description: str | None = Field(None, min_length=20)
    image_url: str | None = None
    category: str | None = None

    # MEH-4423: a negative price reached the price/flag CHECK as a 500.
    @field_validator("is_recurring")
    @classmethod
    def _reject_null_flag(cls, v: bool | None) -> bool | None:
        # MEH-4443 step C: the column becomes NOT NULL; null would be a 500.
        # Omit the field to leave it unchanged.
        if v is None:
            raise invalid_value(
                "null is not allowed; omit the field to leave it unchanged"
            )
        return v

    @field_validator("price_per_person")
    @classmethod
    def _non_negative_price(cls, v: Decimal | None) -> Decimal | None:
        return refuse_negative_price(v)

    # MEH-4467: "15:00+02:00" is a 500 on the first comparison, as in events.py.
    @field_validator("event_time")
    @classmethod
    def _strip_time_offset(cls, v: time | None) -> time | None:
        return naive_wall_clock(v)

    @field_validator("category")
    @classmethod
    def _check_category(cls, v: str | None) -> str | None:
        return _experience_category(v)

    event_date: date | None = None
    event_time: time | None = None
    duration_minutes: int | None = Field(None, ge=15, le=1440)
    location_type: str | None = Field(None, pattern="^(home|public)$")
    city: str | None = Field(default=None, max_length=100)
    address: str | None = None
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)
    max_participants: int | None = Field(None, ge=1, le=500)
    min_participants: int | None = Field(None, ge=1, le=500)  # MEH-2665
    price_per_person: Decimal | None = None
    price_on_request: bool | None = None  # MEH-4423: null = unchanged
    requirements: str | None = None
    included: str | None = Field(None, max_length=1000)  # MEH-4467
    allergens: list[str] | None = Field(None, max_length=MAX_TAG_LIST)
    is_recurring: bool | None = None
    by_arrangement: bool | None = None  # MEH-4019: null = unchanged
    recurring_schedule: str | None = Field(None, max_length=1000)
    # MEH-3441: a recurring workshop's dates. max_length bounds the body
    # (MEH-3022); the rule of 12 upcoming is checked against what is stored.
    sessions: list[ExperienceSessionIn] | None = Field(None, max_length=24)
    # How many people she was told this save cancels, by removing the dates they
    # signed up for. Fewer than there are now → 409 `workshop_cancels_people`.
    # exclude=True, as `seen`: a word about the save, never a column.
    cancels_people: int | None = Field(None, ge=0, exclude=True)
    # MEH-3898: a course's meetings (one sign-up for all). max_length bounds
    # the body (MEH-3022); 2..20 and the future are checked on save.
    course_meetings: list[CourseMeetingIn] | None = Field(None, max_length=40)
    is_active: bool | None = None  # MEH-1419: reversible cancel — mirrors EventUpdate
    # MEH-2663: sign-up happens on WhatsApp, so the host reports the count.
    # Bookkeeping, not content — the router keeps it out of moderation.
    participants_count: int | None = Field(None, ge=0, le=500)
    registration_method: RegistrationMethod | None = None  # MEH-2763
    registration_url: str | None = Field(None, max_length=500)  # MEH-2763

    @field_validator("registration_url")
    @classmethod
    def _validate_registration_url(cls, v: str | None) -> str | None:
        return _url_scheme_validator(v)

    @field_validator("title")
    @classmethod
    def _sanitize_title(cls, v: str | None) -> str | None:
        return reject_emoji(sanitize_text(v, max_length=300))

    @field_validator("description")
    @classmethod
    def _sanitize_description(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=EXPERIENCE_DESCRIPTION_MAX)

    @field_validator("requirements", "included")
    @classmethod
    def _sanitize_requirements(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=EXPERIENCE_REQUIREMENTS_MAX)

    @field_validator("allergens")
    @classmethod
    def _known_allergens_only(cls, v: list[str] | None) -> list[str] | None:
        return normalize_allergens(v)

    @field_validator("address")
    @classmethod
    def _sanitize_address(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=300)

    # MEH-1222: reject malformed image URLs at the write boundary.
    @field_validator("image_url")
    @classmethod
    def _validate_image_url(cls, v: str | None) -> str | None:
        return _image_url_validator(v)


class ExperienceModerationAction(BaseModel):
    """Admin action payload for reject / request-changes."""

    feedback: str | None = Field(None, max_length=2000)
    # MEH-4467: the status the admin's screen showed (app/api_errors.py).
    expected_status: str | None = Field(None, max_length=20)
    # MEH-4467: and the `updated_at` of the text it showed, as approve sends.
    seen_updated_at: datetime | None = None


class ExperienceValidateRequest(BaseModel):
    """Real-time form validation. No auth, no persistence."""

    # MEH-3671: same refusal as ExperienceCreate, so the live check agrees.
    title: Annotated[str, AfterValidator(reject_emoji)] = Field(
        ..., min_length=1, max_length=300
    )
    # MEH-3271: this body goes to the moderation model from a public route, so
    # every string is bounded. The caps are the create form's own
    # (ExperienceCreate: description 5000, city 100); category and location_type
    # are short labels and get 200.
    description: str | None = Field(None, max_length=EXPERIENCE_DESCRIPTION_MAX)
    category: str | None = Field(None, max_length=200)
    city: str | None = Field(None, max_length=100)
    location_type: str | None = Field(None, max_length=200)
    price_per_person: Decimal | None = None
    # MEH-4423: ticked «מחיר בפנייה» — the model reads it, not «חינם».
    price_on_request: bool = False
    max_participants: int | None = None


class ExperienceValidateResult(BaseModel):
    status: str  # APPROVED | FLAGGED | REJECTED
    reason: str | None = None
    suggestion: str | None = None


class ExperienceHostOut(BaseModel):
    id: UUID
    name: str
    # MEH-2476: the host's business, when it is approved — the page links to
    # it and its WhatsApp CTA reaches her. All four are already public on the
    # business page. None for a host whose business is not public.
    producer_id: UUID | None = None
    producer_slug: str | None = None
    producer_name: str | None = None
    producer_phone: str | None = None
    # MEH-4467: the business's own rating, as on its card (null = no reviews).
    avg_rating: float | None = None
    reviews_count: int = 0

    model_config = {"from_attributes": True}


class ExperienceCountOut(BaseModel):
    """MEH-1918 — how many experiences the public feed would show.

    A number and nothing else, on purpose: the nav needs to know whether the
    surface has real supply before it links to it, and any field beyond the
    count would be a second, unaudited public read path.
    """

    count: int


class ExperienceListOut(BaseModel):
    """Public listing — deliberately does NOT expose `address`.
    The full street address is private and only returned by the
    detail endpoint to the owner or an admin.
    """

    id: UUID
    title: str
    description: str
    image_url: str | None = None
    category: str | None = None
    event_date: date
    event_time: time | None = None
    duration_minutes: int | None = None
    location_type: str
    city: str | None = None
    max_participants: int | None = None
    min_participants: int | None = None  # MEH-2665
    participants_count: int = 0
    # MEH-2763: sign-ups taken through the on-site form. participants_count
    # stays the host's own tally (WhatsApp / phone sign-ups); spots_left and
    # the minimum read the two together.
    registered_count: int = 0
    spots_left: int | None = None
    registration_method: str = "site_form"
    registration_url: str | None = None
    price_per_person: Decimal | None = None
    price_on_request: bool = False  # MEH-4423: «מחיר בפנייה», never «חינם»
    is_recurring: bool = False
    # MEH-4019: «בתיאום מראש» — event_date is a placeholder; don't show it.
    by_arrangement: bool = False
    recurring_schedule: str | None = None
    # MEH-3441: upcoming dates with places left; [] = no dates (one pool).
    sessions: list[ExperienceSessionOut] = []
    # MEH-3898: a course's meetings, soonest first; [] = not a course.
    course_meetings: list[CourseMeetingOut] = []
    status: str
    host: ExperienceHostOut | None = None
    # MEH-3894: the host business's first photo (fallback for image_url).
    owner_image_url: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ExperienceDetailOut(ExperienceListOut):
    """Detail view. Includes `address`, `requirements`, and the
    full moderation context — only returned to the owner or an admin
    when the experience is non-approved."""

    address: str | None = None
    requirements: str | None = None
    included: str | None = None
    allergens: list[str] | None = None  # null = nothing declared
    lat: float | None = None
    lng: float | None = None
    # MEH-3180: a paid sign-up with a business whose orders are stopped. The page
    # says «ההרשמה סגורה» instead of the form. None = this answer did not ask.
    signup_closed: bool | None = None
    is_active: bool = True  # MEH-1419: reversible cancel — mirrors EventOut.is_active
    updated_at: datetime | None = None  # MEH-4900: sent back with an approval
    moderation_status: str | None = None
    moderation_reason: str | None = None
    moderation_suggestion: str | None = None
    admin_feedback: str | None = None
    rejection_reason: str | None = None

    model_config = {"from_attributes": True}


class ExperienceMineOut(ExperienceDetailOut):
    """GET /experiences/mine: what only the owner may know about her sign-ups."""

    waiting_count: int = 0
    signup_rows: int = 0
