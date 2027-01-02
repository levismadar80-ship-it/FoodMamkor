"""
Module:    schemas/site
Purpose:   Everything else the site sends or receives: users admin,
           static pages, profile, search, alerts, chat, stats,
           newsletter, contact, click tracking, delivery waitlist, saved
           items, name check.
Does NOT:  Hold any of the larger areas; each has its own module.
Split out of schemas/schemas.py (MEH-3270); the code is moved verbatim and
every name is still importable from app.schemas.schemas.
"""

import datetime as dt
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID
from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    EmailStr,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)
from app.schemas.password import PasswordField
from app.schemas.product_sale import MultiBuyOut, ProductSaleOut, QtyDiscountStep
from app.schemas.product_variants import ProductVariantOut
from app.limits import SEARCH_TERM_IN_MAX
from app.schemas.business_push import PushSubscriptionIn
from app.services.sanitization import person_name, sanitize_text
from app.validation_messages import invalid_value
from app.schemas.schemas import (
    EMAIL_MAX_LENGTH,
    PhoneNumberField,
    SanitizedLabelField,
    SanitizedPersonNameField,
    _LETTER_REGEX,
)
from app.schemas.events import EventOut
from app.schemas.experiences import ExperienceListOut

# MEH-4821: named, so scripts/server_lists.py can write it for the site.
SearchOfferKind = Literal["event", "experience", "group_buy", "rescue"]


class StoryCardUploadRequest(BaseModel):
    image_data: str  # base64-encoded JPEG data URI: "data:image/jpeg;base64,..."


# Admin: Users
class UserAdminOut(BaseModel):
    id: UUID
    email: str
    name: str
    city: str | None = None
    phone: str | None = None
    role: str
    is_blocked: bool = False
    # MEH-2890: true for the SUPER_ADMIN_EMAIL account (no demote / delete).
    is_super_admin: bool = False
    producer_id: UUID | None = None
    favorites_count: int = 0
    # MEH-3226: no-shows still counting against her, and whether that blocks
    # rescue-bag reservations — drives the badge and «שחרור חסימת סלים».
    rescue_active_no_shows: int = 0
    rescue_blocked: bool = False
    # MEH-3735: the group-buy count, separate from the rescue one.
    group_buy_active_no_shows: int = 0
    group_buy_blocked: bool = False
    # Refs MEH-4259: our emails to this address bounce (derived from the Resend
    # events, email_failure_digest.undeliverable_addresses).
    email_undeliverable: bool = False
    created_at: datetime

    model_config = {"from_attributes": True}


class UserRoleUpdate(BaseModel):
    role: str = Field(..., pattern="^(consumer|producer|admin)$")


# Admin: Categories
class CategoryIn(BaseModel):
    name: SanitizedLabelField = Field(
        max_length=100
    )  # MEH-4443: categories.name is String(100); the shared type cuts at 200


class CategoryCreate(CategoryIn):
    """MEH-3255 (D10): a NEW category must answer «דורשת רישיון?» — no
    default, so a create without an explicit choice is a 422, not a silent
    «no». PUT keeps CategoryIn: the flag is not editable through rename."""

    requires_license: bool
    # MEH-3911: the public slug (/producers/<slug>/<region>) in English, typed
    # by the admin. Optional only so older API callers keep working — the admin
    # screen requires it. Without it the server falls back to transliterating
    # the Hebrew name, which is how «kph» and «avgvt-vkynvchym» happened.
    slug: str | None = Field(
        default=None, min_length=2, max_length=50, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$"
    )


# --- Users (users_me.py) ---
# MEH-460 Pkg 2: relocated from routers/users_me.py per ADR-006 R1.
# Pure relocation — fields preserved verbatim. Validators (verify_password,
# validate_password) stay in the change_password handler, not the schema.
class ProfileUpdate(BaseModel):
    """PATCH body — any subset of fields may be omitted."""

    # MEH-1626 chunk 2: the two Chunk-1 SKIPs, now migrated together with the
    # users_me.py gate that made them unsafe on their own. Keeping the outer
    # Field constraints is safe for `name` (its validator raises rather than
    # returning None) but NOT for `phone`, whose ""→None output would trip
    # "Unable to apply constraint 'max_length' to supplied value None" — the
    # same trap Chunk 1 hit and documented on the type itself.
    name: SanitizedPersonNameField | None = Field(None, min_length=1, max_length=200)
    email: EmailStr | None = Field(default=None, max_length=EMAIL_MAX_LENGTH)
    # MEH-3104: required (checked in users_me._change_email) only when `email`
    # really changes. A plain str like PasswordChange.current_password —
    # verify_password is the only authority on it.
    current_password: str | None = Field(None, max_length=256)
    # MEH-4856: only `null`, which removes the photo. A new photo arrives as a
    # file through POST /upload/avatar, never as an address the client names.
    avatar_url: None = None
    city: str | None = Field(None, max_length=100)
    # MEH-1190: phone is the only UI path for OAuth users (who never pass
    # through UserRegister) to add a WhatsApp-alert number. Column already
    # exists (models.py:55, String(20)); no migration.
    phone: PhoneNumberField | None = None


class PasswordChange(BaseModel):
    # current_password stays a plain str (not PasswordField) — old passwords
    # may predate the policy and shorter values must still be acceptable as
    # current. The verify_password call is the only authority on its validity.
    current_password: str = Field(..., min_length=1, max_length=1024)
    # MEH-306: 12-char floor at schema layer; deny-list / HIBP / reuse run in
    # the change_password handler via validate_password.
    new_password: PasswordField


# --- Producer Me (producer_me.py) ---
# MEH-460 Pkg 2: relocated from routers/producer_me.py per ADR-006 R1.
# MEH-2758: the legacy AvailabilityStatusUpdate surface is gone with its two
# endpoints; AvailabilityStateUpdate is the only availability write body.
class AvailabilityStateUpdate(BaseModel):
    state: str = Field(
        ...,
        max_length=50,
        description="accepting_orders | on_vacation",
    )
    vacation_until: date | None = Field(
        None,
        description="Return date when state='on_vacation'; none = \"סגור זמנית\" (MEH-4571)",
    )


class BioGenerateIn(BaseModel):
    # MEH-1173: structured input replaces the free-text {source} + Instagram
    # scrape. `sells` is the one field the "צרו תיאור" button gates on
    # (required); the rest are optional context. MEH-4235: `instagram` is still
    # accepted so an old client keeps working, and it is not sent to the model.
    sells: str = Field(..., min_length=1, max_length=200)
    area: str | None = Field(default=None, max_length=200)
    special: str | None = Field(default=None, max_length=200)
    instagram: str | None = Field(default=None, max_length=200)


# --- Search (search.py) ---
# MEH-460 Pkg 3: relocated from routers/search.py per ADR-006 R1.
# Pure relocation — fields preserved verbatim. SearchOut composes the 3
# Hit classes; all 4 move together so the list[X] references resolve in
# module order. Router-local concerns (_HEBREW_PREFIXES,
# _strip_hebrew_prefix, _empty) stay in search.py — MEH-3257 removed
# _trending_cache and _TRENDING_TTL with /search/trending itself —
# handler-side, not schema fields.
class ProducerHit(BaseModel):
    id: UUID
    name: str
    slug: str | None = None
    city: str | None = None
    avg_rating: float = 0
    reviews_count: int = 0
    image: str | None = None


class ProductHit(BaseModel):
    id: UUID
    name: str
    description: str | None = None
    producer_id: UUID
    producer_name: str
    producer_slug: str | None = None
    # False = sold out, the same answer the business page's order menu gives.
    in_stock: bool = True


class ProductCardOut(BaseModel):
    """A product card on the search results page (GET /search/products).

    `can_add`: one tap can put it in its business's cart (the business takes
    site orders, the product needs no size, option or weight); otherwise the
    card opens the business page. Prices are shekels, as on the product row;
    `variants` are its sizes, so two prices read «מ-» here too.
    """

    id: UUID
    name: str
    image_url: str | None = None
    price_min: Decimal | None = None
    price_max: Decimal | None = None
    price_unit: str | None = None
    variants: list[ProductVariantOut] = []
    producer_id: UUID
    producer_name: str
    producer_slug: str | None = None
    producer_city: str | None = None
    can_add: bool = False
    # What its «+» moves by (product_daily_stock.py); NULL = by one.
    min_order_qty: int | None = None
    order_qty_step: int | None = None
    sale: ProductSaleOut | None = None
    multi_buy: MultiBuyOut | None = None
    qty_discounts: list[QtyDiscountStep] | None = None
    in_stock: bool = True


class CardProductOut(BaseModel):
    """A product shown on a photo of its business's large card. The price
    fields are the product row's, so the card words a price as the page does."""

    name: str
    image_url: str
    price_min: Decimal | None = None
    price_max: Decimal | None = None
    price_unit: str | None = None
    variants: list[ProductVariantOut] = []
    sale: ProductSaleOut | None = None  # while it runs: what the buyer pays

    model_config = {"from_attributes": True}


class CardProductsOut(BaseModel):
    """The products of one business's large card (GET /search/card-products)."""

    producer_id: UUID
    products: list[CardProductOut]


class CategoryHit(BaseModel):
    id: int
    name: str
    # MEH-2139: same reasoning as CategoryOut, including why the type stays
    # optional against a NOT NULL column. Added in the SAME PR as CategoryOut on
    # purpose — a second serializer of the same entity is exactly the edit that
    # gets forgotten, and the switch step would then have found one surface
    # carrying the slug and one silently dropping it. (Past tense: chunk 2 is
    # that step. The reviewer flagged the same stale tense on CategoryOut; this
    # sibling carried it too and was found by grepping rather than by being
    # named.)
    slug: str | None = None
    emoji: str | None = None


class OfferHit(BaseModel):
    """An event, experience, open group buy or surprise bag in search results.

    `title` is null for a bag with no named item (the site calls it a surprise
    bag); `date` is null when there is no one day to show.
    """

    kind: SearchOfferKind
    id: UUID
    title: str | None = None
    producer_name: str | None = None
    city: str | None = None
    date: dt.date | None = None


class SearchOut(BaseModel):
    producers: list[ProducerHit] = []
    products: list[ProductHit] = []
    cities: list[str] = []
    categories: list[CategoryHit] = []
    offers: list[OfferHit] = []
    # MEH-3415: set when nothing matched the query as typed and the results
    # are for the query re-read on the other keyboard layout ("sca" -> "דבש").
    corrected_query: str | None = None


# --- Alerts (alerts.py) ---
# MEH-460 Pkg 4: relocated from routers/alerts.py per ADR-006 R1.
# AlertContent has cross-router callers (events.py, producer_me.py); the
# router re-exports it via `from app.schemas.schemas import AlertContent`
# so existing `from app.services.alert_sends import AlertContent` paths keep
# resolving without touching the callers (same pattern as Pkg 1).
class AlertPrefsIn(BaseModel):
    notify_new_product: bool = True
    notify_new_event: bool = True
    notify_delivery_area: bool = True
    # MEH-1361: new_recipe alert type; defaults mirror the sibling flags.
    notify_new_recipe: bool = True
    # MEH-2828: new_group_buy alert type; defaults to on like the siblings.
    notify_new_group_buy: bool = True
    # MEH-3117: new_rescue alert type; defaults to on like the siblings.
    notify_new_rescue: bool = True
    # MEH-4569: new_post alert type (an update the business wrote).
    notify_new_post: bool = True
    whatsapp_opt_in: bool = False
    push_subscription: dict[str, Any] | None = None

    @field_validator("push_subscription")
    @classmethod
    def _a_push_service(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        # The server POSTs each alert to this endpoint: only a browser's push
        # service, never a host the request chose (SSRF).
        if value is None:
            return None
        try:
            kept = PushSubscriptionIn.model_validate(
                {k: value.get(k) for k in ("endpoint", "keys")}
            )
        except ValidationError:
            # The 422 handler maps this to the approved generic invalid-details copy.
            raise ValueError("invalid push subscription") from None
        # MEH-4891: only what the push needs is stored.
        return kept.model_dump(include={"endpoint", "keys"})


class SavedUndoIn(BaseModel):
    """MEH-3135: «ביטול» on a removed save. What the removal answered, sent
    back as it came (services/favorite_undo.py)."""

    saved_at: datetime | None = None


class FavoriteUndoIn(SavedUndoIn):
    alerts: AlertPrefsIn | None = None


class AlertPrefsOut(BaseModel):
    enabled: bool
    notify_new_product: bool
    notify_new_event: bool
    notify_delivery_area: bool
    notify_new_recipe: bool
    notify_new_group_buy: bool
    notify_new_rescue: bool
    notify_new_post: bool
    whatsapp_opt_in: bool
    has_push: bool


class AlertReachOut(BaseModel):
    """MEH-4281: how many customers a new item of each kind would reach now."""

    new_product: int
    # MEH-4467: an update of the business. `new_post_now` leaves out whoever
    # already heard from it lately (the day and week caps in routers/alerts.py).
    new_post: int
    new_post_now: int
    # Null: an update posted now tells them now. Else the morning it waits for.
    new_post_at: datetime | None = None
    # An earlier update's alert already waits for that morning and takes
    # everyone's one a week, so `new_post_now` is 0.
    new_post_waiting: bool = False


class AlertContent(BaseModel):
    """MEH-447: collapse (title, body, url) into a single payload object so
    fire_alerts stays under PLR0913's 5-arg threshold without losing
    keyword clarity at call sites."""

    title: str
    body: str
    url: str = "/"
    # MEH-4467: the line WhatsApp shows instead of the title. An update's title
    # only repeats the business name, which the template already says.
    whatsapp_line: str | None = None
    # MEH-4467: the update the alert is about, kept on its alert_log rows.
    post_id: UUID | None = None


# --- Chat (chat.py) ---
# MEH-460 Pkg 4: relocated from routers/chat.py per ADR-006 R1.
# ChatRequest composes list[ChatMessage]; all 3 moved together so the
# reference resolves in module order. Router-local concerns (CHAT_MODEL,
# MAX_HISTORY_TURNS, MAX_OUTPUT_TOKENS, SYSTEM_PROMPT, _strip_markdown,
# _get_client) stay in chat.py — handler-side, not schema fields.
# MEH-3010: what a visitor may type, matching the widget's maxLength
# (frontend/components/ChatWidget.jsx:467). A bot posting straight to /chat
# skips the widget, so the server holds the same line. Assistant turns echo
# our own replies back and keep the wider 2000.
CHAT_USER_MESSAGE_MAX = 500


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def _cap_user_message(self) -> "ChatMessage":
        if self.role == "user" and len(self.content) > CHAT_USER_MESSAGE_MAX:
            raise ValueError(f"user message over {CHAT_USER_MESSAGE_MAX} chars")
        return self


class ChatSubject(BaseModel):
    """MEH-4821: the page the chat was opened on, when it is about one thing.
    The id only: the server reads the facts (services/chat_page_subject.py)."""

    kind: Literal["event", "experience", "group_buy", "rescue_bag", "organizer"]
    id: UUID


class ChatGuide(BaseModel):
    """MEH-4821: a guide for businesses, by its key in chat_guides.json."""

    kind: Literal["guide"]
    key: str = Field(pattern=r"^[a-z_]{1,40}$")


class ChatRequest(BaseModel):
    # Full conversation history. Client tracks the state and re-sends
    # each turn — the API is stateless. We trim server-side as a backstop.
    messages: list[ChatMessage] = Field(min_length=1, max_length=40)
    # MEH-3489: the business page the visitor asked from. Optional; the
    # server reads it only as a public business (approved, not a test).
    producer_id: UUID | None = None
    # MEH-4821: the language of the page the chat is open on.
    locale: Literal["he", "en"] = "he"
    # MEH-4821: a page about one event, bag, guide… Its business is found from
    # it, so it wins over producer_id.
    subject: Annotated[ChatSubject | ChatGuide, Field(discriminator="kind")] | None = (
        None
    )


class ChatLink(BaseModel):
    """A name the reply uses and the page it leads to (a path on our site)."""

    text: str
    href: str


class ChatResponse(BaseModel):
    reply: str
    links: list[ChatLink] = []


# --- Marketing (marketing.py) ---
# MEH-460 Pkg 5 (FINAL): relocated from routers/marketing.py per ADR-006 R1.
# ContactIn's @field_validator validators call sanitize_text — already
# imported at the top of this file (line 9). Handler-side concerns
# (_send_contact_email, rate-limit decorators) stay in marketing.py.
class StatsOut(BaseModel):
    producers_count: int
    categories_count: int


class OpportunitiesTabOut(BaseModel):
    """Whether «הזדמנויות» is in the phone's bottom bar (GET /opportunities-tab)."""

    shown: bool


class NewsletterIn(BaseModel):
    email: EmailStr = Field(max_length=EMAIL_MAX_LENGTH)


# MEH-1330: the unsubscribe link carries a stateless signed token (the
# subscriber's email in a scoped JWT) — no DB column, no raw email in the URL.
class NewsletterUnsubscribeIn(BaseModel):
    token: str = Field(..., min_length=1, max_length=2000)


# MEH-3300 (D13): the confirm link's signed token (scope newsletter_confirm, 48 h).
class NewsletterConfirmIn(BaseModel):
    token: str = Field(..., min_length=1, max_length=2000)


# MEH-3079: the weekly owner summary's unsubscribe link — same shape, its own
# token scope (services/weekly_owner_summary.py).
class WeeklySummaryUnsubscribeIn(BaseModel):
    token: str = Field(..., min_length=1, max_length=2048)


# MEH-3212: the owner's own switch for the weekly summary, under /producers/me.
class WeeklySummarySettingIn(BaseModel):
    enabled: bool


class WeeklySummarySettingOut(BaseModel):
    # enabled = the business gets the email (not opted out).
    # available = the email is switched on for the site at all
    # (WEEKLY_OWNER_SUMMARY_ENABLED); the dashboard hides the switch when not.
    enabled: bool
    available: bool


# Page freshness: the «כן, הכול נכון» link in the monthly email.
class PageFreshnessConfirmIn(BaseModel):
    token: str = Field(..., min_length=1, max_length=2048)


class PageFreshnessConfirmOut(BaseModel):
    business_name: str
    confirmed_at: datetime


# MEH-1113: contact-form topic whitelist → Hebrew label. Single source of
# truth for both the ContactIn validator (keys = allowed values) and the
# router's label mapping (marketing.py imports this) — avoids the two-parallel-
# mechanisms drift (workflow Smell #1). No DB column: topic is prepended to the
# stored message + the email subject. "general" is the missing/None default.
# The order is the order of the form's topic picker: the frontend reads these
# keys from frontend/lib/server-constants.json (03/12/2026).
CONTACT_TOPIC_LABELS = {
    "general": "שאלה כללית",
    "business": "פנייה של בית עסק",
    "correction": "תיקון מידע באתר",
    "order": "בעיה בהזמנה",  # MEH-4118: from the order page
    "other": "אחר",
}


class ContactIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    email: EmailStr = Field(max_length=EMAIL_MAX_LENGTH)
    message: str = Field(..., min_length=1, max_length=5000)
    # MEH-1113: optional whitelisted topic. None → treated as "general".
    topic: str | None = None
    # MEH-4118: whose order it is about, from the link beside the order. Kept
    # for the topic "order" only. Text, not UUID: a link cut on the way must
    # not stop her message (routers/marketing._order_business).
    producer_id: str | None = Field(None, max_length=64)

    @field_validator("name")
    @classmethod
    def _sanitize_name(cls, v: str) -> str:
        name = person_name(sanitize_text(v, max_length=200) or "")
        if not name:  # MEH-4900: only a web address is no name
            raise invalid_value("name has no words")
        return name

    @field_validator("message")
    @classmethod
    def _sanitize_message(cls, v: str) -> str | str | None:
        return sanitize_text(v, max_length=5000)

    @field_validator("topic")
    @classmethod
    def _validate_topic(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if v not in CONTACT_TOPIC_LABELS:
            raise ValueError("נושא הפנייה אינו תקין")
        return v


# --- Producers (router) ---
# MEH-460 Pkg 5 (FINAL): relocated from routers/producers.py per ADR-006 R1.
# producers.py is a central component — only the class itself moved.
# Handler-side concerns (_VALID_CONTACT_METHODS frozenset at producers.py:216,
# the record_contact_click handler) stay in the router.
class ContactClickIn(BaseModel):
    method: str = Field(max_length=50)
    # MEH-4613: the search term from `?st=` on the page url, if any. Checked
    # and normalized by services/search_terms (it only adds to a stored row).
    search_term: str | None = Field(None, max_length=SEARCH_TERM_IN_MAX)


# MEH-1677: 60 chars after trim. The cap and producer_whatsapp_clicks.city's
# String(60) are two halves of one bound -- widening either alone re-opens the
# truncation this exists to prevent.
COVERAGE_CITY_MAX_LENGTH: int = 60


class WhatsAppClickIn(BaseModel):
    """MEH-1677: OPTIONAL body of POST /producers/{id}/whatsapp-click.

    The endpoint took no body before this. It still accepts none -- the
    anonymous path uses `navigator.sendBeacon`, which cannot set
    `Content-Type: application/json` (it sends text/plain, which FastAPI
    rejects with 422), so a REQUIRED body would break every anonymous
    WhatsApp click on the site. Only the coverage CTA sends a body, and it
    uses fetch(keepalive) for exactly that reason.

    `city` is validated SOFTLY on purpose: a value that is not in the
    canonical city list is still STORED, not dropped. The point of the
    capture is to learn where demand actually is, including spellings and
    localities our list does not carry yet -- discarding those would delete
    the most interesting rows.
    """

    city: str | None = None
    # MEH-4613: as ContactClickIn.search_term.
    search_term: str | None = Field(None, max_length=SEARCH_TERM_IN_MAX)

    @field_validator("city", mode="before")
    @classmethod
    def _validate_city(cls, v: object) -> str | None:
        if v is None:
            return None
        if not isinstance(v, str):
            raise invalid_value("city must be a string")
        trimmed = v.strip()
        if not trimmed:
            return None
        # MEH-555 bug pattern: a free-text str feeding an admin/dashboard
        # surface accepts punctuation- or digit-only junk ("???", "123")
        # unless a letter class is required. city feeds the post-launch
        # demand-by-city card, so junk here is not cosmetic -- it becomes a
        # phantom "city" in that feed. Letters counted AFTER strip, per the
        # pattern. min_count=1, matching the sibling city validator above
        # (`_validate_city_letters`): a legitimate short Hebrew name
        # ("בת ים", "לוד") must clear the floor.
        #
        # DIVERGENCE from that sibling, deliberate: it RAISES, because city is
        # required there and a stripped-to-nothing value must 422. Here city is
        # optional telemetry on a fire-and-forget beacon, so junk DROPS to None
        # and the click is still logged. That is this endpoint's own stated
        # principle (MEH-1627, routers/producers.py): "losing attribution beats
        # losing the click" -- a 422 would discard a real click over a bad
        # city. Soft validation is unaffected: an unknown REAL locality has
        # letters and still stores as-is.
        if not _LETTER_REGEX.sub("", trimmed):
            return None
        return trimmed[:COVERAGE_CITY_MAX_LENGTH]


# Control characters (incl. \n / \r) are in the same class: the value is
# echoed into an email, and a newline in it is an extra line in the mail body.
_CITY_URLISH_REGEX = re.compile(r"[./:@\\\x00-\x1f\x7f]|https?|www", re.IGNORECASE)


class DeliveryWaitlistIn(BaseModel):
    """MEH-2618: body of POST /producers/{id}/delivery-waitlist.

    Unlike WhatsAppClickIn above, `city` is REQUIRED and RAISES: this is a
    form the visitor fills on purpose, not a beacon — a junk city here would
    make a promise («נודיע לך כשיגיעו ל???») that can never be kept. Same
    letter floor as the siblings (MEH-555), same 60-char cap as
    producer_whatsapp_clicks.city so the dashboard's demand row can one day
    count both sources on one key.
    """

    email: EmailStr = Field(max_length=EMAIL_MAX_LENGTH)
    city: str = Field(..., min_length=1, max_length=COVERAGE_CITY_MAX_LENGTH)
    # MEH-2673: «אשמח לארח נקודת מסירה ב{עיר}» — optional, absent = False, so
    # the pre-MEH-2673 form keeps working unchanged.
    wants_to_host: bool = False

    @field_validator("email", mode="after")
    @classmethod
    def _normalize_email(cls, v: str) -> str:
        return v.strip().lower()

    @field_validator("city", mode="after")
    @classmethod
    def _validate_city(cls, v: str) -> str:
        trimmed = v.strip()
        if not _LETTER_REGEX.sub("", trimmed):
            raise ValueError("עיר חייבת להכיל אותיות")
        # The value is echoed verbatim into the email we send to this address
        # (subject + body). A URL-shaped "city" would put attacker text and a
        # link into mail sent under the platform's name. No Israeli locality
        # carries any of these characters; hyphens and parentheses do occur
        # («בנימינה-גבעת עדה», «יקנעם (מושבה)») and stay allowed.
        if _CITY_URLISH_REGEX.search(trimmed):
            raise ValueError("עיר לא יכולה להכיל קישור")
        return trimmed


class DeliveryWaitlistOut(BaseModel):
    """MEH-2618: `added` (201) on a new row, `exists` (200) when the same
    email already waits for the same business + city — the form shows the
    same calm confirmation for both.

    MEH-2673 `host_confirm` — only when the request ticked «אשמח לארח»:
    `sent` = a confirmation mail went out now · `already_sent` = THIS
    business+city's link already went to the address within the last 24 h,
    nothing new was sent (the form says «check your inbox» instead of a false
    «we sent») · `limit_reached` = the address hit its daily cap of
    confirmation mails across businesses/cities, nothing was sent for this
    one (the form says «try again tomorrow», never «check your inbox») ·
    `confirmed` = this row is already a host. None when the box was not
    ticked."""

    status: Literal["added", "exists"]
    host_confirm: (
        Literal["sent", "already_sent", "limit_reached", "confirmed"] | None
    ) = None


class DeliveryWaitlistUnsubscribeIn(BaseModel):
    """MEH-2618: the signed token from the «לא רוצה עדכונים» link."""

    token: str = Field(..., min_length=1, max_length=2000)


class DeliveryWaitlistHostConfirmIn(BaseModel):
    """MEH-2673: the signed token from the «אשמח לארח» confirmation link.
    Its own model so a change to the unsubscribe input never changes this
    endpoint."""

    token: str = Field(..., min_length=1, max_length=2000)


class SearchMissIn(BaseModel):
    """Body of POST /search/miss: the words the dropdown found nothing for."""

    q: str = Field(max_length=200)


class SearchImpressionsIn(BaseModel):
    """MEH-4613: body of POST /producers/search-impressions — the term a
    visitor searched on /producers and the businesses the page showed for it.

    Sent by the browser, not counted on GET /producers, because the list is
    edge-cached (30 s) and also fetched by the server render: the backend
    sees neither every search nor only real ones. Soft on purpose like the
    view beacon: services/search_terms normalizes the term (or drops it) and
    only approved businesses are counted."""

    search_term: str | None = Field(None, max_length=SEARCH_TERM_IN_MAX)
    producer_ids: list[UUID] = Field(default_factory=list, max_length=60)


class ItemClickIn(BaseModel):
    """MEH-4623: body of POST /producers/{id}/item-click — a visitor opened a
    product's sheet or a gallery photo on the business page. `item` is the
    product id or the photo URL; services/item_interest checks it belongs to
    the business (or counts nothing)."""

    kind: Literal["product", "photo"]
    item: str = Field(..., min_length=1, max_length=1000)


class ProducerViewIn(BaseModel):
    """MEH-2159: body of POST /producers/{id}/view.

    `referrer` is the `?from=` value off the PAGE url (ProducerCard.jsx:205
    builds `/{slug}?from={referrer}`). It reaches the API for the first time
    here: before this endpoint the page-url query string was never forwarded
    by either fetch, so `producer_page_views.referrer` was NULL for every row
    ever written.

    Only its size is checked at the schema layer — `record_analytics_event`
    normalizes against the `_ALLOWED_REFERRERS` allowlist and writes NULL for
    anything else (services/analytics.py:213, applied at :305). A 422 here
    would turn a fire-and-forget beacon into a client error for a value the
    writer would have discarded anyway.
    """

    referrer: str | None = Field(None, max_length=2000)
    # MEH-4613: the search term from `?st=`, if the visitor came from a
    # search. Same soft handling: services/search_terms normalizes it and only
    # adds to a row a real search stored, so a stray value is a no-op.
    search_term: str | None = Field(None, max_length=SEARCH_TERM_IN_MAX)


# --- Admin: vacation mode (admin_extra.py) ---
# MEH-509 PR2a: typed wrapper over the AdminSetting key-value store for the
# two vacation_* keys. Shared by GET + POST /admin/settings/vacation so the
# wire shape is identical in both directions.
class VacationModeState(BaseModel):
    active: bool
    return_date: date | None = None

    @model_validator(mode="after")
    def _require_return_date_when_active(self) -> "VacationModeState":
        if self.active and self.return_date is None:
            raise ValueError("חובה לציין תאריך חזרה כשמצב חופשה מופעל")
        return self


# --- Admin: undelivered WhatsApp messages (admin_whatsapp.py) ---
# MEH-771 Chunk C: shape of GET /admin/whatsapp/failed. One row per
# outbound message that did NOT reach the recipient (status='failed' or
# 'window_expired') in the last 7 days. error_code / error_message /
# updated_at are nullable — populated by the webhook reconcile path
# (Chunk B) when Meta returns an error object, or left NULL when the
# status was set at send time (e.g. immediate window_expired).
class OutboundMessageAdminOut(BaseModel):
    id: UUID
    to_phone: str
    kind: str
    status: str
    error_code: int | None = None
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime | None = None

    model_config = {"from_attributes": True}


# MEH-3404: one row of the admin's sent-email log (services/email_log.py).
class EmailLogOut(BaseModel):
    id: UUID
    created_at: datetime
    kind: str
    # The account's address when the email went to it, else «***@domain».
    recipient: str
    business_name: str | None = None
    status: Literal[
        "complained",
        "bounced",
        "failed",
        "delivered",
        "delayed",
        "redirected",
        "sent",
    ]
    can_resend: bool
    resent_at: datetime | None = None


# MEH-4069: one kind of email that nobody waits for (services/email_stops.py).
class EmailStopsOut(BaseModel):
    kind: str
    sent: int
    # None: this email has no stop link.
    stopped: int | None
    spam: int


class EmailLogListOut(BaseModel):
    items: list[EmailLogOut]
    # Only on the first page of the whole list, else None.
    stops: list[EmailStopsOut] | None = None


# MEH-2557: saved recipes / events / experiences (table saved_items, MEH-2556).
SavedItemType = Literal["recipe", "event", "experience"]


class SavedItemRefOut(BaseModel):
    """One saved item, ids only — hydrates the hearts' cache in one call."""

    item_type: SavedItemType
    item_id: UUID


class SavedRecipeOut(BaseModel):
    """Card fields only. Deliberately NOT ProducerRecipeOut: that shape carries
    moderation_notes, which is owner/admin context, not public."""

    id: UUID
    title: str
    description: str | None = None
    image_url: str | None = None
    prep_time_min: int | None = None
    cook_time_min: int | None = None
    producer_name: str
    producer_slug: str | None = None
    saved_at: datetime


class SavedEventOut(EventOut):
    saved_at: datetime


class SavedExperienceOut(ExperienceListOut):
    # Not on ExperienceListOut: the public feed lists active ones only. A saved
    # one may since have been cancelled by its host — the page labels it.
    is_active: bool = True
    saved_at: datetime


class SavedItemsOut(BaseModel):
    """GET /users/me/saved — newest save first within each type. Only items
    that are still public are listed; a deleted or hidden one drops out."""

    recipes: list[SavedRecipeOut]
    events: list[SavedEventOut]
    experiences: list[SavedExperienceOut]


class NameMatch(BaseModel):
    """One live business whose name equals the name being registered."""

    id: str
    slug: str | None
    name: str
    city: str | None


class NameCheckOut(BaseModel):
    """GET /producer-name-check (MEH-3086) — at most three matches."""

    matches: list[NameMatch]


# --- MEH-4467: one optional question at the end of a step ---
STEP_ANSWER_MAX = 500


def _step_answer(value: str) -> str:
    return (sanitize_text(value, max_length=STEP_ANSWER_MAX) or "").strip()


StepAnswer = Annotated[
    str, Field(max_length=STEP_ANSWER_MAX), AfterValidator(_step_answer)
]


def _fit_answer(value: object) -> object:
    if not isinstance(value, str):
        return value
    return value[:STEP_ANSWER_MAX].encode("utf-8", "ignore").decode()


# Beside a step that must go through (deleting an account): words that are too
# long or broken are cut, never a reason to refuse the step.
StepAnswerCut = Annotated[StepAnswer, BeforeValidator(_fit_answer)]


class StepAnswerIn(BaseModel):
    """Body of POST /producers/me/answer: «מה היה קשה או לא ברור?»."""

    place: Literal["shop_opened"]
    text: StepAnswer = Field(min_length=1)
