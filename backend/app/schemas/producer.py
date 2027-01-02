"""
Module:    schemas/producer
Purpose:   The business page, write side: create, admin create, owner
           update, admin update, plus AVAILABILITY_STATES and
           normalize_google_place_id, which services import.
Does NOT:  Hold the read side (schemas/producer_out.py) or the shared
           field validators (schemas.py).
Split out of schemas/schemas.py (MEH-3270); the code is moved verbatim and
every name is still importable from app.schemas.schemas.
"""

import re
from datetime import date
from typing import Annotated, Any, Literal, Self
from uuid import UUID
from pydantic import (
    BaseModel,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)
from app.cuisine_styles import MAX_CUISINE_STYLES, CuisineStyle  # MEH-4368
from app.schemas.partner_stores import (
    LOCATION_MODE_MESSAGE,
    NATIONWIDE_REQUIRES_DELIVERY_MESSAGE,
    MAX_PARTNER_STORES,
    has_location_way,
    normalize_partner_stores,
)
from app.schemas.market_stands import (  # MEH-4423
    MAX_MARKET_STANDS,
    MarketStandIn,
    cap_market_stands,
    stands_follow_flag,
)
from app.limits import (
    DELIVERY_CITIES_DETAIL,
    DELIVERY_ZONES_DETAIL,
    MAX_DELIVERY_ZONES,
    OPENING_HOURS_MAX,
    GALLERY_IMAGES_DETAIL,
    MAX_DELIVERY_CITIES,
    MAX_GALLERY_IMAGES,
    MAX_SMALL_LIST,
    cap_list,
)
from app.models.product_orders import PRODUCT_LEAD_DAYS_MAX  # MEH-4145
from app.services.sanitization import sanitize_text
from app.utils.clock import israel_today
from app.validation_messages import invalid_value, not_in_list
from app.schemas.schemas import (
    BUSINESS_NAME_MAX,
    EMAIL_MAX_LENGTH,
    MAX_DELIVERY_MONEY,
    SanitizedBusinessNameField,
    SanitizedLabelField,
    SanitizedPersonNameField,
    _cap_categories_validator,
    _contact_method_validator,
    _custom_questions_validator,
    _image_url_list_validator,
    _image_url_validator,
    _min_letters_validator,
    _normalize_contact_email,
    _normalize_instagram,
    _order_window_validator,
    _payment_info_validator,
    _phone_validator,
    _special_hours_validator,
    _extra_hours_validator,
    EXTRA_HOURS_KINDS,
    _tiktok_validator,
    _url_scheme_validator,
    _whatsapp_group_validator,
)
from app.schemas.seen import SeenMixin  # MEH-3625
from app.schemas import delivery_time  # MEH-3511
from app.schemas.catalog import (
    DeliveryAreaCreate,
    DeliveryZoneIn,
    check_zones,
    ProducerOfferCreate,
)


# MEH-4821: named, so scripts/server_lists.py can write it for the site.
KashrutDairy = Literal["dairy", "meat", "parve"]


# --- Producer ---
# MEH-291 → MEH-2758 → MEH-2782: the availability enum is pause-only, like
# Google / Etsy / Wolt / Uber Eats — hours (the order window) plus one pause
# switch. `available_today` / `full_this_week` were removed: MEH-2758 stopped
# every write, and alembic f2b8d4c61a07 moved the rows still holding them to
# accepting_orders, so the read and write sets are the same two values again.
# The earliest «שנת הקמה» a business may write; the site's forms read it too.
MIN_ESTABLISHED_YEAR = 1800

AVAILABILITY_STATES = (
    "accepting_orders",  # default — «פתוח להזמנות»
    "on_vacation",  # «בהפסקה» (requires vacation_until)
)
WRITABLE_AVAILABILITY_STATES = AVAILABILITY_STATES

# One size for the admin's private notes, a new business and an edit alike:
# the create form used to keep 2,000 letters and drop the rest (MEH-4467).
ADMIN_NOTES_MAX = 10_000


# MEH-2272 chunk 2: `state_to_legacy` (enum -> legacy pair) is gone. Its last
# callers were the dict responses in routers/producer_me.py; no response
# carries is_available_today / availability_status any more.


# MEH-1490: normalize the Google Place ID. Blank → None (admin clears the
# mapping). URL-safe charset only ([A-Za-z0-9_-]) — a place_id is exactly that,
# so a pasted Maps URL (contains "/", ":", ".") is rejected with a clear Hebrew
# error instead of being stored and silently 204-ing forever. MEH-2582: one
# function for both writers (ProducerUpdate and GooglePlaceIdIn).
def normalize_google_place_id(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip()
    if not v:
        return None
    if len(v) > 300:
        raise ValueError("מזהה Google Place ארוך מדי")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", v):
        raise ValueError(
            "מזהה Google Place לא תקין. הדביקי את ה-place_id בלבד (לא כתובת URL)"
        )
    return v


class PageDetailsMixin(BaseModel):
    """What the admin form shows both on «הוספת בית עסק» and on the edit page,
    with its checks. The create and the edit inherit it, so a field cannot be
    known to one and dropped by the other (25/12/2026: twelve were). It does not
    say who may write a field: the owner's PUT is limited by
    _PRODUCER_WRITABLE_FIELDS (services/producer_owner_update.py).
    """

    # MEH-1490: admin-only Google Maps Place ID mapping. Present on the shared
    # ProducerUpdate schema but withheld from _PRODUCER_WRITABLE_FIELDS in
    # routers/producer_me.py, so only the admin PUT (admin.py bulk setattr) can
    # write it — owners cannot self-map. Validated below (URL-safe charset,
    # ≤300). No rating value is ever accepted or stored (live-fetch only).
    google_place_id: str | None = None
    owner_photo_url: str | None = Field(default=None, max_length=500)
    # MEH-1242 PR5: owner-editable opening hours (free text). Was absent from
    # ProducerUpdate — so both the owner PUT and the admin PUT (admin.py:214,
    # same schema) silently dropped it. Present on ProducerOwnerOut already.
    opening_hours: str | None = Field(None, max_length=OPENING_HOURS_MAX)
    # MEH-1508 ch2: business-level dietary scope — owner declares, admin
    # cross-checks. Shared by the owner PUT (producer_me.py, gated by
    # _PRODUCER_WRITABLE_FIELDS) and the admin PUT (admin.py bulk setattr).
    # Validated below — the columns are NOT NULL, so the validator rejects an
    # explicit null (an omitted field is dropped by exclude_unset, never validated).
    vegan_scope: str | None = None
    vegetarian_scope: str | None = None
    gluten_free_facility: str | None = None
    lactose_free_facility: str | None = None
    # MEH-2072: the licence expiry the admin reads off the document. Present on
    # the shared ProducerUpdate schema but withheld from
    # _PRODUCER_WRITABLE_FIELDS in routers/producer_me.py, so only the admin PUT
    # (admin.py bulk setattr) can write it — exactly the google_place_id
    # arrangement above, and for the same reason: this is a record of what the
    # ADMIN verified against a document, so an owner-writable version would be
    # self-certification. A test asserts the owner PUT cannot write it.
    #
    # Deliberately NO validator. A past date is legitimate input — capturing an
    # already-lapsed licence during review is precisely the case this ticket
    # exists to make visible — so vacation_until's "must not be in the past"
    # rule would be actively wrong here. Explicit null clears the value.
    license_expires_at: date | None = None
    # MEH-1494 chunk B: the editor's reasoning for the pick. ADMIN-ONLY in both
    # directions — absent from _PRODUCER_WRITABLE_FIELDS so an owner cannot
    # write her own citation, and never on a public serializer (asserted by
    # name in test_meh1494_recommended_at_note.py). `recommended_at` is NOT
    # here: it is stamped from the transition in admin.py, not supplied by the
    # caller, so accepting it would be a second authority over the same clock.
    #
    # The 500-char cap is the card's own ruling: it rejected `String(500)` on
    # the COLUMN (an editorial note is internal text and the column stays Text)
    # and said the length limit belongs in chunk B's validator. This is it.
    recommended_note: str | None = Field(default=None, max_length=500)
    # MEH-291 — the 4-value availability enum; since MEH-2272 the only
    # availability field this schema accepts.
    availability_state: str | None = None
    vacation_until: date | None = None
    # MEH-1541: self-reported founding year (optional). Range-validated below
    # (1800 ≤ year ≤ current year). Shared by the owner PUT (producer_me.py,
    # gated by _PRODUCER_WRITABLE_FIELDS) and the admin PUT (admin.py bulk setattr).
    established_year: int | None = None

    # MEH-1494 chunk B: the editor's note is free text an admin types, so it
    # gets the MEH-555 floor like every other admin-visible free-text field —
    # "???" is exactly the input that rule exists to reject.
    #
    # Blank clears the field rather than failing. That distinction is the
    # reason this is not a bare `_min_letters_validator`: an admin removing a
    # note she no longer stands behind is a legitimate edit, and the un-pick
    # path in admin.py deliberately does NOT clear the note, so clearing it by
    # hand has to be possible. Sending nothing at all leaves it untouched
    # (`exclude_unset`); sending "" or whitespace is the explicit clear.
    #
    # REUSES: backend/app/schemas/schemas.py:252 (_min_letters_validator) —
    # same floor, same Hebrew message, same three scripts (MEH-2236).
    @field_validator("recommended_note")
    @classmethod
    def _validate_recommended_note(cls, v: str | None) -> str | None:
        if v is None:
            return v
        cleaned = sanitize_text(v, max_length=500)
        if cleaned is None or not cleaned.strip():
            return None
        return _min_letters_validator(cleaned)

    # MEH-1490: see normalize_google_place_id above.
    @field_validator("google_place_id")
    @classmethod
    def _validate_google_place_id(cls, v: str | None) -> str | None:
        return normalize_google_place_id(v)

    # MEH-1508 ch2: the validation debt from chunk 1 — VARCHAR has no enum type,
    # so the app is the only guard. These run ONLY on an explicitly-provided value
    # (Pydantic v2 validate_default=False), so an omitted field is untouched; an
    # explicit null is rejected because the columns are NOT NULL and a null write
    # would 500 on the constraint.
    @field_validator("vegan_scope", "vegetarian_scope")
    @classmethod
    def _validate_dietary_scope(cls, v: str | None) -> str | None:
        allowed = {"unknown", "some", "all"}
        if v not in allowed:
            raise not_in_list(allowed)
        return v

    @field_validator("gluten_free_facility", "lactose_free_facility")
    @classmethod
    def _validate_facility_scope(cls, v: str | None) -> str | None:
        allowed = {"unknown", "shared", "dedicated"}
        if v not in allowed:
            raise not_in_list(allowed)
        return v

    @field_validator("availability_state")
    @classmethod
    def _validate_availability_state(cls, v: str | None) -> str | None:
        # MEH-2758: membership only. The pause-only rule needs the CURRENT
        # state (an admin form resubmitting a legacy row's unchanged value must
        # still save), so it lives in admin.py, not here.
        if v is not None and v not in AVAILABILITY_STATES:
            raise not_in_list(AVAILABILITY_STATES)
        return v

    @model_validator(mode="after")
    def _validate_vacation_until(self) -> Self:
        # AUD-039: the admin write path must not persist an already-past
        # return date. Israel-tz "today" (not server UTC) so an admin in
        # Israel isn't blocked on a date that's still today locally. Only
        # guards the vacation intent — a stale date on a non-vacation update
        # is ignored (the router/serializer already clears it).
        if (
            self.availability_state == "on_vacation"
            and self.vacation_until is not None
            and self.vacation_until < israel_today()
        ):
            raise ValueError("תאריך החזרה לחופשה חייב להיות עתידי")
        return self

    # MEH-1541: founding-year range guard. Runs ONLY on an explicitly-provided
    # value (an omitted field is dropped by exclude_unset, never validated); an
    # explicit null clears the column (nullable). Upper bound is Israel-tz
    # "today" year so an owner near new-year isn't blocked on a valid current
    # year. Out-of-range → 422 with the single Hebrew detail the spec locks.
    @field_validator("established_year")
    @classmethod
    def _validate_established_year(cls, v: int | None) -> int | None:
        if v is None:
            return None
        if v < MIN_ESTABLISHED_YEAR or v > israel_today().year:
            raise ValueError("שנת ההקמה לא תקינה")
        return v

    # MEH-1335: owner photo — image-URL guard, not just scheme (MEH-1222 class).
    @field_validator("owner_photo_url")
    @classmethod
    def _validate_owner_photo_url(cls, v: str | None) -> str | None:
        return _image_url_validator(v)


class ProducerAdminCreate(PageDetailsMixin):
    """Used by admin form — pre-approved, supports all extended fields."""

    # MEH-2322: True = a DRAFT prepared for its owner to claim (owner-claim
    # link, routers/producer_claim.py) — status "draft", no owner, not live.
    # False (default) = today's behaviour: pre-approved and live at once.
    as_draft: bool = False
    # MEH-3883: True = the admin saw the 409 list of businesses that look
    # like this one and chose to create it anyway. Not stored.
    allow_duplicate: bool = False
    name: SanitizedBusinessNameField = Field(max_length=BUSINESS_NAME_MAX)
    # MEH-1626 chunk 3: surfaced by the family-based guard, NOT by the
    # asymmetry scan — both siblings were equally unvalidated, so the pair
    # looked symmetric and was invisible to a comparison-based check.
    contact_name: SanitizedPersonNameField | None = None
    description: str | None = None
    short_description: str | None = None
    owner_bio: str | None = None  # MEH-3338
    # MEH-3611: the logo, set by the admin form (or the «הוסף למהמקור»
    # extension's profile picture) on a page built for its owner.
    logo_url: str | None = Field(default=None, max_length=500)
    # MEH-3339 (review): the admin form shows these on create too.
    secondary_phone: str | None = None
    secondary_phone_label: str | None = Field(default=None, max_length=30)
    city: str | None = Field(default=None, max_length=100)
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)
    phone: str | None = None
    instagram: str | None = None  # capped after normalising (_normalize_instagram)
    website: str | None = Field(default=None, max_length=200)
    whatsapp_group: str | None = Field(default=None, max_length=300)
    # MEH-17
    primary_contact_method: str = "whatsapp"
    contact_email: EmailStr | None = Field(default=None, max_length=EMAIL_MAX_LENGTH)
    # MEH-296 3d: admin parity with ProducerUpdate's contact channels.
    facebook: str | None = Field(default=None, max_length=200)
    tiktok: str | None = Field(default=None, max_length=200)  # MEH-4564
    external_order_form: str | None = Field(default=None, max_length=500)
    # MEH-4564: table-booking link (Ontopo, Tabit…).
    reservation_url: str | None = Field(default=None, max_length=500)
    slug: str | None = Field(None, max_length=100)
    top_product_name: SanitizedLabelField | None = None
    price_range: str | None = Field(default=None, max_length=100)
    grass_fed: bool = False
    organic_certified: bool = False
    # MEH-293/MEH-479: dietary flags moved to products.is_X.
    has_delivery: bool = False
    pickup_points: bool = False
    kosher: str | None = Field(default=None, max_length=50)
    # MEH-530: admin form can persist the full license value verbatim
    # (manual-approval flow), still bounded by the 20-char DB column.
    producer_license_number: str | None = Field(default=None, max_length=20)
    # MEH-4571: «נפתח בקרוב» — a page built before the business opens.
    opening_date: date | None = None
    admin_notes: str | None = None
    # MEH-766 ch3: is_verified removed from admin create — verification is via
    # grant-verified (verified_at) only; column stays at default False (drops ch6).
    # MEH-18
    is_recommended: bool = False
    in_season_until: date | None = None  # as on ProducerAdminUpdate
    images: list[str] = Field(default_factory=list, max_length=MAX_GALLERY_IMAGES)
    category_ids: list[int] = Field(default_factory=list, max_length=MAX_SMALL_LIST)
    delivery_area_cities: list[Annotated[str, Field(max_length=100)]] = Field(
        default_factory=list, max_length=MAX_DELIVERY_CITIES
    )  # simple comma-split list
    # MEH-213 — location mode
    has_physical_location: bool = True
    offers_delivery: bool = False
    # MEH-2447: «איסוף או ביקור בתיאום מראש» — meaningful only with a place.
    by_arrangement: bool = False
    delivery_nationwide: bool = False
    delivery_cities: list[Annotated[str, Field(max_length=100)]] = Field(
        default_factory=list, max_length=MAX_DELIVERY_CITIES
    )
    # MEH-1255: nationwide exclusion list ("לכל הארץ חוץ מ:") — only legal
    # with delivery_nationwide=true (validator below + DB CHECK
    # delivery_excluded_requires_nationwide).
    delivery_excluded_cities: list[Annotated[str, Field(max_length=100)]] = Field(
        default_factory=list, max_length=MAX_DELIVERY_CITIES
    )
    # MEH-3977: «נמכר דרך חנויות אחרות» — store names, normalised below.
    partner_stores: list[str] = Field(
        default_factory=list, max_length=MAX_PARTNER_STORES
    )
    # MEH-4423 (T9): «דוכן בשוק» — sells at a market stand; satisfies the
    # location mode alone. The stands are producer_locations rows, sent here
    # as on registration (an admin create once made the flag with no stand).
    sells_at_markets: bool = False
    market_stands: list[MarketStandIn] = Field(
        default_factory=list, max_length=MAX_MARKET_STANDS
    )

    @field_validator("partner_stores", mode="before")
    @classmethod
    def _partner_stores_meh3977(cls, v: Any) -> Any:
        return normalize_partner_stores(v)

    @field_validator("market_stands", mode="before")
    @classmethod
    def _cap_market_stands_meh4423(cls, v: Any) -> Any:
        return cap_market_stands(v)

    # MEH-1297: cap categories (admin create); 5 since MEH-2925.
    @field_validator("category_ids")
    @classmethod
    def _cap_categories(cls, v: list[int]) -> list[int] | list[int] | None:
        return _cap_categories_validator(v)

    @field_validator("description")
    @classmethod
    def _sanitize_description(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=2000)

    @field_validator("short_description")
    @classmethod
    def _sanitize_short_description(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=200)

    # MEH-3338: the admin fills "מאחורי העסק" when she builds a page on the
    # owner's behalf. Same sanitize + 300 cap as ProducerUpdate.owner_bio.
    @field_validator("owner_bio")
    @classmethod
    def _sanitize_owner_bio(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=300)

    @field_validator("admin_notes")
    @classmethod
    def _sanitize_admin_notes(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=ADMIN_NOTES_MAX)

    # MEH-296 3d: same boundary guards as ProducerUpdate (reuse Chunk-2 helpers).
    @field_validator("primary_contact_method")
    @classmethod
    def _validate_primary_contact_method(cls, v: str) -> str | str | None:
        return _contact_method_validator(v)

    @field_validator("tiktok")
    @classmethod
    def _validate_tiktok(cls, v: str | None) -> str | None:
        return _tiktok_validator(v)

    @field_validator("website", "facebook", "external_order_form", "reservation_url")
    @classmethod
    def _validate_contact_urls(cls, v: str | None) -> str | None:
        return _url_scheme_validator(v)

    # MEH-1537: phone / whatsapp_group format + contact_email empty→None.
    @field_validator("phone")
    @classmethod
    def _validate_phone(cls, v: str | None) -> str | None:
        return _phone_validator(v)

    # MEH-3339 (review): same rules as ProducerUpdate on the create path.
    @field_validator("secondary_phone")
    @classmethod
    def _validate_secondary_phone(cls, v: str | None) -> str | None:
        return _phone_validator(v)

    @field_validator("secondary_phone_label")
    @classmethod
    def _sanitize_secondary_phone_label(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=30) or None

    @model_validator(mode="after")
    def _create_label_needs_a_number(self) -> Self:
        if self.secondary_phone_label and not self.secondary_phone:
            raise ValueError("לתווית של הטלפון הנוסף צריך גם מספר")
        return self

    @field_validator("whatsapp_group")
    @classmethod
    def _validate_whatsapp_group(cls, v: str | None) -> str | None:
        return _whatsapp_group_validator(v)

    # MEH-1608: URL/@ → bare handle (the renderer builds the link itself).
    @field_validator("instagram")
    @classmethod
    def _normalize_instagram_handle(cls, v: str | None) -> str | None:
        return _normalize_instagram(v)

    @field_validator("contact_email", mode="before")
    @classmethod
    def _normalize_email(cls, v: Any) -> Any:
        return _normalize_contact_email(v)

    # MEH-1222: reject malformed image URLs in the producer photo array.
    @field_validator("images")
    @classmethod
    def _validate_images(cls, v: list[str]) -> list[str] | list[str] | None:
        return _image_url_list_validator(v)

    # MEH-3611: same image-URL guard as ProducerUpdate.logo_url.
    @field_validator("logo_url")
    @classmethod
    def _validate_logo_url(cls, v: str | None) -> str | None:
        return _image_url_validator(v)

    @model_validator(mode="after")
    def _validate_location_mode(self) -> Self:
        # MEH-4423: the flag and the stand rows are one fact, as on
        # registration; stands sent without the flag are dropped.
        self.market_stands = stands_follow_flag(
            self.sells_at_markets, self.market_stands
        )
        # MEH-3977: partner stores alone are a valid way to reach customers.
        if not has_location_way(self):  # MEH-4467
            raise ValueError(LOCATION_MODE_MESSAGE)
        if self.by_arrangement and not self.has_physical_location:
            raise ValueError("«בתיאום מראש» מסמנים רק כשיש מקום שהלקוחות מגיעים אליו")
        # MEH-903 A: XOR now guards delivery_area_cities (the delivery_areas store)
        # instead of the legacy delivery_cities column — same nationwide-XOR-cities
        # semantic, only the field source changed.
        if self.delivery_nationwide and len(self.delivery_area_cities) > 0:
            raise ValueError("לא ניתן לבחור גם משלוחים לכל הארץ וגם ערים ספציפיות")
        # MEH-1255: an exclusion list is only meaningful in nationwide mode.
        if self.delivery_excluded_cities and not self.delivery_nationwide:
            raise ValueError("ערים מוחרגות אפשריות רק עם משלוחים לכל הארץ")
        # MEH-1879: nationwide scope on a business that declares no delivery is
        # the contradiction CHECK producer_nationwide_requires_delivery rejects
        # (MEH-1849, models.py:466). Create has no stored row to merge against,
        # so the effective-state guard in services/delivery_validation.py does
        # not fit here — this is the create-path half of the same invariant.
        # Both fields carry defaults (False/False), so a payload naming only
        # delivery_nationwide would otherwise reach the DB and 500.
        if self.delivery_nationwide and not self.offers_delivery:
            raise ValueError(NATIONWIDE_REQUIRES_DELIVERY_MESSAGE)
        return self

    @field_validator("images", mode="before")
    @classmethod
    def _cap_images_meh3022(cls, v: Any) -> Any:
        # MEH-3022: Hebrew sentence before pydantic's English max_length one.
        return cap_list(v, MAX_GALLERY_IMAGES, GALLERY_IMAGES_DETAIL)

    @field_validator(
        "delivery_area_cities",
        "delivery_cities",
        "delivery_excluded_cities",
        mode="before",
    )
    @classmethod
    def _cap_delivery_meh3022(cls, v: Any) -> Any:
        # MEH-3022: Hebrew sentence before pydantic's English max_length one.
        return cap_list(v, MAX_DELIVERY_CITIES, DELIVERY_CITIES_DETAIL)


class ProducerUpdate(PageDetailsMixin, SeenMixin):
    name: SanitizedBusinessNameField | None = None
    # MEH-1626 chunk 3: surfaced by the family-based guard, NOT by the
    # asymmetry scan — both siblings were equally unvalidated, so the pair
    # looked symmetric and was invisible to a comparison-based check.
    contact_name: SanitizedPersonNameField | None = None
    description: str | None = None
    short_description: str | None = None
    city: str | None = Field(default=None, max_length=100)
    # MEH-829: editable street address (private — admin/owner only on the *Out
    # side). Mirrors the ProducerRegister cap.
    address: str | None = Field(default=None, max_length=255)
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)
    phone: str | None = None
    # MEH-3339: an optional second number + its short label ("להזמנות").
    # Every CTA stays on `phone`; this is shown as one quiet text line.
    secondary_phone: str | None = None
    secondary_phone_label: str | None = Field(default=None, max_length=30)
    instagram: str | None = None  # capped after normalising (_normalize_instagram)
    website: str | None = Field(default=None, max_length=200)
    whatsapp_group: str | None = Field(default=None, max_length=300)
    # MEH-17
    primary_contact_method: str | None = None
    contact_email: EmailStr | None = Field(default=None, max_length=EMAIL_MAX_LENGTH)
    # MEH-296: extra contact channels (http(s) URL-guarded below).
    facebook: str | None = Field(default=None, max_length=200)
    tiktok: str | None = Field(default=None, max_length=200)  # MEH-4564
    external_order_form: str | None = Field(default=None, max_length=500)
    # MEH-4564: table-booking link (Ontopo, Tabit…).
    reservation_url: str | None = Field(default=None, max_length=500)
    slug: str | None = Field(None, max_length=100)
    top_product_name: SanitizedLabelField | None = None
    # MEH-2137 switch: the owner now votes by IDENTITY. Ownership cannot be
    # checked here — it needs the DB — so producer_me.py 422s a product that
    # belongs to someone else, and syncs top_product_name from it. Sending
    # `null` clears the vote.
    top_product_id: UUID | None = None
    price_range: str | None = Field(default=None, max_length=100)
    # MEH-1335: owner story fields (public OwnerCard data path). owner_bio is
    # bleach-stripped + capped at 300 below (mirrors short_description);
    # owner_photo_url gets the MEH-1222 image-URL guard (http(s) scheme + the
    # "https://bread.jpg" bare-filename-host rejection) — it feeds next/image
    # on the public producer page, same surface class as images[].
    owner_bio: str | None = None
    # MEH-3611: the logo. Same image-URL guard as owner_photo_url; ownership
    # (MEH-3247) is checked in PUT /producers/me.
    logo_url: str | None = Field(default=None, max_length=500)
    grass_fed: bool | None = None
    organic_certified: bool | None = None
    # «עסק של מילואימניקים» — owner-declared. NOT NULL column: an explicit null
    # is rejected below (an omitted field is dropped by exclude_unset).
    reservist_owned: bool | None = None
    # MEH-293/MEH-479: dietary flags moved to products.is_X.
    has_delivery: bool | None = None
    pickup_points: bool | None = None
    kosher: str | None = Field(default=None, max_length=50)
    # MEH-530: optional patch field. Router calls ensure_license_for_categories
    # whenever category_ids OR producer_license_number is in the body — see
    # routers/producer_me.py + routers/admin.py.
    producer_license_number: str | None = Field(default=None, max_length=20)
    admin_notes: str | None = Field(None, max_length=ADMIN_NOTES_MAX)
    # MEH-766 ch3: is_verified removed from ProducerUpdate — the admin PUT
    # setattr-loop can no longer write it (verification = grant-verified only).
    #
    # MEH-18. Reachable from the OWNER's PUT (producer_me.py, gated by
    # _PRODUCER_WRITABLE_FIELDS, which excludes it) and the ADMIN PUT
    # (admin.py bulk setattr) — and the admin path is the only way the
    # editorial pick can be switched on at all. MEH-1494's chunk-B checklist
    # called this a redundant declaration to delete; measured 06/09, deleting
    # it would ship a dead toggle, and no test drives the flip through the
    # admin PUT, so CI would have stayed green. Corrected on the card.
    is_recommended: bool | None = None
    # MEH-2272: the two legacy availability fields are no longer accepted
    # here. They were writes onto columns that nothing reads since MEH-2271;
    # on the admin PUT they still reached those columns through the bulk
    # setattr. A stale client sending either key has it ignored (no
    # extra="forbid" on this model), not a 422.
    images: list[str] | None = Field(None, max_length=MAX_GALLERY_IMAGES)
    status: str | None = Field(None, max_length=50)
    # MEH-3137: grower declaration for ירקות/פירות (services/farmer_declaration.py).
    farmer_declaration_accepted: bool = False
    category_ids: list[int] | None = Field(None, max_length=MAX_SMALL_LIST)
    delivery_area_cities: list[Annotated[str, Field(max_length=100)]] | None = Field(
        None, max_length=MAX_DELIVERY_CITIES
    )  # admin form: simple list of city names
    # MEH-1644: structured rows from the dashboard DeliveryCard — carries the
    # whitelist-validated delivery_day per city (DeliveryAreaCreate). Takes
    # precedence over delivery_area_cities in producer_me when both are sent.
    delivery_areas: list[DeliveryAreaCreate] | None = Field(
        None, max_length=MAX_DELIVERY_CITIES
    )
    # MEH-3484: named zones. Omitted = zones and memberships stay as stored;
    # [] = no zones (each city keeps the values it had). See
    # services/delivery_zones.py for the write.
    delivery_zones: list[DeliveryZoneIn] | None = Field(
        None, max_length=MAX_DELIVERY_ZONES + 1
    )
    # MEH-1823 chunk 2: the owner's single offer, written through the same PUT
    # as delivery_areas. Three-valued on purpose, and the distinction is
    # load-bearing because `exclude_unset` cannot tell the last two apart on
    # its own — producer_me consults `model_fields_set`:
    #   omitted            -> no change (the existing offer is left alone)
    #   explicit null      -> deactivate the current offer
    #   an object          -> replace: deactivate any active row, insert this one
    # Replace-not-update keeps the unique partial index satisfied without an
    # UPSERT, and leaves the superseded row as history.
    active_offer: ProducerOfferCreate | None = None
    # MEH-213 — location mode
    has_physical_location: bool | None = None
    offers_delivery: bool | None = None
    # MEH-2447: read AND has_physical_location, so a partial update that turns
    # the place off leaves a stale True harmless (no CHECK, migration b8ee10dc69a9).
    by_arrangement: bool | None = None
    delivery_nationwide: bool | None = None
    # MEH-4379: «המטבח שלכם» — dairy / meat / parve; explicit null clears.
    kashrut_dairy: KashrutDairy | None = None
    delivery_cities: list[Annotated[str, Field(max_length=100)]] | None = Field(
        None, max_length=MAX_DELIVERY_CITIES
    )
    # MEH-1255: nationwide exclusion list. Schema validator catches the
    # explicit nationwide=false + excluded case; the routers guard the
    # EFFECTIVE state on partial updates (excluded sent while the stored
    # delivery_nationwide is false) so the DB CHECK never 500s.
    delivery_excluded_cities: list[Annotated[str, Field(max_length=100)]] | None = (
        Field(None, max_length=MAX_DELIVERY_CITIES)
    )
    # MEH-3977: «נמכר דרך חנויות אחרות». [] clears; explicit null is refused
    # (NOT NULL column) by the validator below.
    partner_stores: list[str] | None = Field(None, max_length=MAX_PARTNER_STORES)
    # MEH-4423: «דוכן בשוק». Explicit null is refused (NOT NULL column).
    sells_at_markets: bool | None = None
    # MEH-4368: «סגנון מטבח» — codes from app/cuisine_styles.py, up to
    # MAX_CUISINE_STYLES; an unknown code is a 422. [] or null clears.
    cuisine_styles: list[CuisineStyle] | None = Field(
        None, max_length=MAX_CUISINE_STYLES
    )
    # MEH-210 Phase 2 — custom WhatsApp question chips
    custom_questions: list[str] | None = Field(None, max_length=MAX_SMALL_LIST)
    # MEH-4571: «נפתח בקרוב» until this Israel day; explicit null clears it.
    # No past-date check: a past date is simply "open", and the admin form
    # resubmits every field, so a check would block unrelated saves.
    opening_date: date | None = None
    # MEH-1543: optional weekly order-acceptance window. dict (per-day
    # open/close) or explicit null to clear. Validated below (day keys, HH:MM
    # 24h, close>open → 422 Hebrew). Owner-writable path opened in
    # producer_me.py (_PRODUCER_WRITABLE_FIELDS).
    order_window: dict[str, Any] | None = None
    # MEH-1889 chunk A: per-date overrides above order_window. Validated by
    # _special_hours_validator; explicit null clears it, same as order_window.
    special_hours: dict[str, Any] | None = None
    # MEH-4563: «שעות נוספות» (a 24/7 self-service fridge). Validated by
    # _extra_hours_validator; explicit null clears it. Capped at the number of
    # kinds, since each kind appears once (MEH-3022).
    extra_hours: list[dict[str, Any]] | None = Field(
        None, max_length=len(EXTRA_HOURS_KINDS)
    )
    # MEH-3035: how the business takes payment. Validated below
    # (_payment_info_validator). Owner-writable via producer_me.py
    # (_PRODUCER_WRITABLE_FIELDS, MEH-3035 chunk 2, with PaymentInfoEditor).
    payment_info: dict[str, Any] | None = None
    # MEH-1577: structured delivery cost (whole shekels, producer-level).
    # Validated below — both reject negatives, free_delivery_above additionally
    # rejects 0. delivery_fee=0 is ACCEPTED and meaningful ("משלוח חינם"), which
    # is why the two rules differ. Explicit null clears the value. Owner-writable
    # path opened in producer_me.py (_PRODUCER_WRITABLE_FIELDS).
    delivery_fee: int | None = None
    free_delivery_above: int | None = None
    # MEH-3511: business-wide delivery time (business days) and order minimum.
    # Validated below; owner-writable via producer_me.py
    # (_PRODUCER_WRITABLE_FIELDS). Explicit null clears.
    delivery_days_min: int | None = None
    delivery_days_max: int | None = None
    delivery_min_order: int | None = None
    # MEH-4145: «מזמינים לפחות X ימים מראש», 1..30. Explicit null clears.
    order_lead_days: int | None = None

    # MEH-1297: cap categories (admin/owner update); 5 since MEH-2925. None passes through.
    @field_validator("category_ids")
    @classmethod
    def _cap_categories(cls, v: list[int] | None) -> list[int] | None:
        return _cap_categories_validator(v)

    @field_validator("description")
    @classmethod
    def _sanitize_description(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=2000)

    @field_validator("short_description")
    @classmethod
    def _sanitize_short_description(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=200)

    # MEH-829: sanitize the owner-editable address on PATCH /producers/me, same
    # bleach strip as the register path (_sanitize_address on ProducerRegister).
    @field_validator("address")
    @classmethod
    def _sanitize_address(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=255)

    # MEH-1335: owner bio — strip HTML + cap at 300 (spec: "כמה מילים עלייך",
    # dashboard textarea counter matches this server-side cap).
    @field_validator("owner_bio")
    @classmethod
    def _sanitize_owner_bio(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=300)

    # MEH-1335: owner photo — image-URL guard, not just scheme (MEH-1222 class).
    @field_validator("logo_url")
    @classmethod
    def _validate_logo_url(cls, v: str | None) -> str | None:
        return _image_url_validator(v)

    @field_validator("grass_fed", "has_delivery", "organic_certified")
    @classmethod
    def _reject_null_flag(cls, v: bool | None) -> bool | None:
        # MEH-4443 step C: the column becomes NOT NULL; null would be a 500.
        # Omit the field to leave it unchanged.
        if v is None:
            raise invalid_value(
                "null is not allowed; omit the field to leave it unchanged"
            )
        return v

    @field_validator("reservist_owned")
    @classmethod
    def _reject_null_reservist_owned(cls, v: bool | None) -> bool | None:
        if v is None:
            raise invalid_value(
                "null is not allowed; omit the field to leave it unchanged"
            )
        return v

    @field_validator("order_window")
    @classmethod
    def _validate_order_window(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        return _order_window_validator(v)

    @field_validator("special_hours")
    @classmethod
    def _validate_special_hours(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        return _special_hours_validator(v)

    @field_validator("extra_hours")
    @classmethod
    def _validate_extra_hours(
        cls, v: list[dict[str, Any]] | None
    ) -> list[dict[str, Any]] | None:
        return _extra_hours_validator(v)

    @field_validator("payment_info")
    @classmethod
    def _validate_payment_info(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        return _payment_info_validator(v)

    # MEH-2153: delegates to the shared guard so the count/length/trim rules
    # that MEH-210 Phase 2 wrote inline live in one place, and picks up the
    # dedupe they were missing.
    @field_validator("custom_questions")
    @classmethod
    def _validate_custom_questions(cls, v: list[str] | None) -> list[str] | None:
        return _custom_questions_validator(v)

    @field_validator("primary_contact_method")
    @classmethod
    def _validate_primary_contact_method(cls, v: str | None) -> str | None:
        return _contact_method_validator(v)

    @field_validator("tiktok")
    @classmethod
    def _validate_tiktok(cls, v: str | None) -> str | None:
        return _tiktok_validator(v)

    @field_validator("website", "facebook", "external_order_form", "reservation_url")
    @classmethod
    def _validate_contact_urls(cls, v: str | None) -> str | None:
        return _url_scheme_validator(v)

    # MEH-1537: phone / whatsapp_group format + contact_email empty→None. This
    # schema backs BOTH the owner PUT /producers/me and the admin PUT (admin.py
    # bulk setattr), so validating here covers both write paths at once.
    @field_validator("phone")
    @classmethod
    def _validate_phone(cls, v: str | None) -> str | None:
        return _phone_validator(v)

    # MEH-3339: same format rule as `phone`; the label is plain text.
    @field_validator("secondary_phone")
    @classmethod
    def _validate_secondary_phone(cls, v: str | None) -> str | None:
        return _phone_validator(v)

    @field_validator("secondary_phone_label")
    @classmethod
    def _sanitize_secondary_phone_label(cls, v: str | None) -> str | None:
        return sanitize_text(v, max_length=30) or None

    # MEH-3339: the number/label pair is judged on the MERGED state in the
    # PUT handlers (services/producer_me_writes.py:reconcile_secondary_phone), not here.

    @field_validator("whatsapp_group")
    @classmethod
    def _validate_whatsapp_group(cls, v: str | None) -> str | None:
        return _whatsapp_group_validator(v)

    # MEH-1676: the owner's switch for the public «לשאול בוואטסאפ» CTA, off by default
    # (column since MEH-1677). Optional so an absent key leaves it alone; an
    # explicit null is refused because the column is NOT NULL.
    coverage_cta_enabled: bool | None = None

    @field_validator("coverage_cta_enabled")
    @classmethod
    def _coverage_cta_not_null(cls, v: bool | None) -> bool | None:
        if v is None:
            raise ValueError("coverage_cta_enabled must be true or false")
        return v

    # MEH-1608: URL/@ → bare handle (the renderer builds the link itself).
    @field_validator("instagram")
    @classmethod
    def _normalize_instagram_handle(cls, v: str | None) -> str | None:
        return _normalize_instagram(v)

    @field_validator("contact_email", mode="before")
    @classmethod
    def _normalize_email(cls, v: Any) -> Any:
        return _normalize_contact_email(v)

    # MEH-1222: reject malformed image URLs in the producer photo array.
    @field_validator("images")
    @classmethod
    def _validate_images(cls, v: list[str] | None) -> list[str] | None:
        return _image_url_list_validator(v)

    @field_validator("delivery_zones", mode="before")
    @classmethod
    def _cap_zones_meh3484(cls, v: Any) -> Any:
        return cap_list(v, MAX_DELIVERY_ZONES, DELIVERY_ZONES_DETAIL)

    @model_validator(mode="after")
    def _validate_zones_meh3484(self) -> Self:
        check_zones(self.delivery_zones)
        # MEH-3511: a nationwide business MAY have zones — areas on other
        # terms («גוש דן, אקספרס») that win over «כל הארץ» in their cities.
        # The flat city list stays exclusive with nationwide (DB CHECK).
        return self

    @field_validator("delivery_days_min", "delivery_days_max")
    @classmethod
    def _business_days_meh3511(cls, v: int | None) -> int | None:
        return delivery_time.business_days(v)

    @field_validator("delivery_min_order")
    @classmethod
    def _min_order_meh3511(cls, v: int | None) -> int | None:
        if v is None:
            return None
        if v < 0:
            raise ValueError("מינימום הזמנה לא יכול להיות שלילי")
        if v > MAX_DELIVERY_MONEY:
            raise ValueError("מינימום הזמנה גבוה מדי")
        return v

    @field_validator("order_lead_days")
    @classmethod
    def _order_lead_days_meh4145(cls, v: int | None) -> int | None:
        if v is not None and not 1 <= v <= PRODUCT_LEAD_DAYS_MAX:
            raise ValueError(
                f"מספר הימים להזמנה מראש צריך להיות בין 1 ל-{PRODUCT_LEAD_DAYS_MAX}"
            )
        return v

    @model_validator(mode="after")
    def _days_range_meh3511(self) -> Self:
        delivery_time.check_range(self.delivery_days_min, self.delivery_days_max)
        return self

    @field_validator("cuisine_styles", mode="before")
    @classmethod
    def _cuisine_styles_meh4368(cls, v: Any) -> Any:
        """null clears (the column is NOT NULL); a repeat counts once."""
        if v is None:
            return []
        if isinstance(v, list):
            try:
                return list(dict.fromkeys(v))
            except TypeError:  # a list or object inside: the Literal check answers 422
                return v
        return v

    @field_validator("partner_stores", mode="before")
    @classmethod
    def _partner_stores_meh3977(cls, v: Any) -> Any:
        if v is None:
            raise ValueError("ערך לא תקין לרשימת החנויות")
        return normalize_partner_stores(v)

    def _check_places(self) -> None:
        hp = self.has_physical_location
        od = self.offers_delivery
        # Only validate when both are explicitly set (partial updates allowed)
        # MEH-3977: partner stores sent in the same body count; the stored
        # value is read by delivery_validation.ensure_location_mode.
        # When partner_stores is not in the body, the stored list decides
        # (ensure_location_mode reads it), so only a sent empty list raises here.
        if (
            hp is False
            and od is False
            and "partner_stores" in self.model_fields_set
            and not self.partner_stores
            # MEH-4423 (review F8): only a flag sent false here; when it is
            # absent the stored value decides (ensure_location_mode).
            and "sells_at_markets" in self.model_fields_set
            and self.sells_at_markets is not True
        ):
            raise ValueError(LOCATION_MODE_MESSAGE)
        # MEH-4423: explicit null would hit the NOT NULL column as a 500.
        if (
            "sells_at_markets" in self.model_fields_set
            and self.sells_at_markets is None
        ):
            raise invalid_value(
                "null is not allowed; omit the field to leave it unchanged"
            )
        if self.by_arrangement and hp is False:
            raise ValueError("«בתיאום מראש» מסמנים רק כשיש מקום שהלקוחות מגיעים אליו")
        # MEH-2447: explicit null would hit the NOT NULL column as a 500.
        if "by_arrangement" in self.model_fields_set and self.by_arrangement is None:
            raise invalid_value(
                "null is not allowed; omit the field to leave it unchanged"
            )
        # MEH-2447: no place left → no arrangement left either, so a stale True
        # never outlives the place it described.
        if hp is False and "by_arrangement" not in self.model_fields_set:
            self.by_arrangement = False

    def _check_delivery_reach(self) -> None:
        od = self.offers_delivery
        dn = self.delivery_nationwide
        # MEH-903 A: XOR now guards delivery_area_cities (the delivery_areas store)
        # instead of the legacy delivery_cities column — same nationwide-XOR-cities
        # semantic, only the field source changed.
        dc = self.delivery_area_cities
        if dn and dc and len(dc) > 0:
            raise ValueError("לא ניתן לבחור גם משלוחים לכל הארץ וגם ערים ספציפיות")
        # MEH-1644: the structured-rows path (delivery_areas) is the same
        # cities store — the nationwide XOR must hold for it too. Gated on
        # model_fields_set so a partial update that omits the field (default
        # []) is not misread as "no cities".
        if dn and "delivery_areas" in self.model_fields_set and self.delivery_areas:
            raise ValueError("לא ניתן לבחור גם משלוחים לכל הארץ וגם ערים ספציפיות")
        # MEH-1255: excluded cities sent together with an explicit
        # nationwide=false is always invalid (partial-update effective-state
        # check lives in the routers).
        if self.delivery_excluded_cities and dn is False:
            raise ValueError("ערים מוחרגות אפשריות רק עם משלוחים לכל הארץ")
        # MEH-1879: nationwide=true sent together with an explicit
        # offers_delivery=false is always invalid, whatever the stored row
        # says. `od is False` and not `not od`: None means "field absent from
        # this partial update", which is the effective-state guard's job
        # (services/delivery_validation.py), not this one.
        if dn and od is False:
            raise ValueError(NATIONWIDE_REQUIRES_DELIVERY_MESSAGE)

    @model_validator(mode="after")
    def _validate_location_mode(self) -> Self:
        self._check_places()
        self._check_delivery_reach()
        return self

    # MEH-1577: a bad payload is a clean 422 here. Since MEH-4467 the table also
    # refuses a negative amount (ck_producers_amounts), as a 500; the ceiling is
    # held only here. Both the
    # owner PUT (producer_me.py) and the admin PUT (admin.py) build
    # ProducerUpdate, so both paths are covered here.
    #
    # The ceiling is not decoration. The columns are Postgres INTEGER (max
    # 2147483647); without an upper bound a larger value passes validation and
    # raises NumericValueOutOfRange at flush — a 500 instead of a 422.
    # MAX_DELIVERY_MONEY sits far below the
    # INTEGER ceiling on purpose: any real delivery fee or free-delivery
    # threshold is orders of magnitude under ₪1,000,000, so the bound doubles as
    # a typo catch and is a product-level cap, not a storage-level one.
    @field_validator("delivery_fee")
    @classmethod
    def _validate_delivery_fee(cls, v: int | None) -> int | None:
        if v is None:
            return None
        # 0 is legal and load-bearing: it is how an owner says "delivery is
        # free", distinct from NULL ("not stated"). Only negatives are rejected.
        if v < 0:
            raise ValueError("דמי משלוח לא יכולים להיות שליליים")
        if v > MAX_DELIVERY_MONEY:
            raise ValueError("דמי משלוח גבוהים מדי")
        return v

    @field_validator("free_delivery_above")
    @classmethod
    def _validate_free_delivery_above(cls, v: int | None) -> int | None:
        if v is None:
            return None
        # Stricter than delivery_fee by one value: a "free above ₪0" threshold
        # says nothing (every order clears it), so 0 is rejected here while it
        # is accepted above.
        if v <= 0:
            raise ValueError("סף למשלוח חינם חייב להיות גדול מאפס")
        if v > MAX_DELIVERY_MONEY:
            raise ValueError("סף למשלוח חינם גבוה מדי")
        return v

    @field_validator("images", mode="before")
    @classmethod
    def _cap_images_meh3022(cls, v: Any) -> Any:
        # MEH-3022: Hebrew sentence before pydantic's English max_length one.
        return cap_list(v, MAX_GALLERY_IMAGES, GALLERY_IMAGES_DETAIL)

    @field_validator(
        "delivery_area_cities",
        "delivery_areas",
        "delivery_cities",
        "delivery_excluded_cities",
        mode="before",
    )
    @classmethod
    def _cap_delivery_meh3022(cls, v: Any) -> Any:
        # MEH-3022: Hebrew sentence before pydantic's English max_length one.
        return cap_list(v, MAX_DELIVERY_CITIES, DELIVERY_CITIES_DETAIL)


class ProducerAdminUpdate(ProducerUpdate):
    """MEH-1287 chunk B: the admin write shape — everything an owner may edit,
    plus what only an editor may set (today: `in_season_until`).

    A SUBCLASS rather than a field added to `ProducerUpdate`, because
    `ProducerUpdate` is the OWNER's schema and is shared by both PUT handlers
    (`producer_me.py` and `admin.py`). Chunk A pinned `in_season_until`'s
    absence from it by name, and that guard is the anti-self-curation rule in
    mechanical form: seasonality is the editor's judgement about a business,
    not the business's claim about itself (the ADR-030 principle, applied to a
    different surface). A subclass field does not join its parent's
    `model_fields`, so the guard still holds and the owner endpoint — which
    annotates `ProducerUpdate` — cannot receive the field at all.

    Note this is stronger than the `_PRODUCER_WRITABLE_FIELDS` whitelist that
    already filters the owner PUT: the whitelist drops the value after parsing,
    while this keeps the field off the owner's schema entirely, so it never
    appears in the owner's OpenAPI shape and no future edit to that whitelist
    can open it.
    """

    # A DATE, inclusive, in the Israel calendar: the business is in season
    # UNTIL this day. `None` clears the mark. There is deliberately no upper
    # bound — an editor curating a year ahead is a judgement call, not an
    # error, and the module only ever asks whether today is still inside it.
    in_season_until: date | None = None
