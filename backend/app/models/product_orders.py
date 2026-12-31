"""
Module:   product_orders
Purpose:  The tables behind on-site ordering («בקשת הזמנה»): a business's
          ordering settings, an order, its lines, and the log of its status
          changes.
Touches:  DB tables producer_order_settings / product_orders /
          product_order_items / product_order_events. No other side effects.
Does NOT: change an order's status — services/product_order_state.py is the
          only writer of `status` and of the event log. Does NOT record a
          payment: customer money never passes through the site (ADR-042 §5).
          Does NOT hold the product price — that stays on `products.price_min`
          / `price_max` (models.py), copied onto the order line at order time.
Related:  app/models/models.py (Product.price_unit / is_orderable / in_stock /
          contains_alcohol; its last line imports this module so Alembic's
          env.py, which imports models.py only, sees these tables), backend/alembic/versions/
          20261114_2130_d5a7c3e9f1b4_meh3218_product_orders.py (the CHECKs
          these tuples mirror), tests/test_meh3218_product_orders.py
History:  MEH-3218 (creation; stage 1 of MEH-3216); MEH-3262 (stage 2a:
          producer_order_windows, slot_minutes, lead_time_hours); MEH-3263
          (stage 2b: product_order_phone_codes, status token, delivery city,
          idempotency key, the proposed-change columns); MEH-4038
          (product_orders.owner_note)

Lives in its own module, not in models.py, because models.py is on the
file-size baseline and does not grow (code-execution.md §16).
"""
# growth-ok: Mapped[...] = mapped_column(...) wraps to more lines; no new part (MEH-4467)

import uuid
from typing import Literal, get_args

from sqlalchemy import (
    CHAR,
    Boolean,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    Time,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import declared_attr, relationship

from app.models.utc_datetime import CreatedAt, UpdatedAt, UtcDateTime, check_in
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from datetime import time
from sqlalchemy.orm import Mapped, mapped_column
from typing import Any

# The vocabularies live here once. The DB CHECKs in revision d5a7c3e9f1b4
# mirror them and tests/test_meh3218_product_orders.py pins the two together —
# a new value means a new revision AND an entry here, never one without the
# other (the RESCUE_ORDER_STATUSES precedent).
#
# `payment_status` has ONE value today: the buyer pays the business directly.
# The column exists so on-site payment can be added later as a CHECK widening
# plus new values, not as a rewrite of every query that reads an order.
# MEH-2936: bottle / box added (revision c7e2a9d4f1b8). They count like `unit`:
# only the weighed units make a price an estimate (WEIGHED_PRICE_UNITS).
# MEH-3474: pack («למארז») added (revision e4b8d2f6a1c3), counted like `unit`.
# MEH-4423: jar / liter / tray / pan / loaf / person added (revision
# 9ac559e2a63a), all counted like `unit`.
# The one list: schemas.product_order_offer.PriceUnit and the rescue counted
# units are taken from it (clone-ratchet, MEH-4423).
PriceUnit = Literal[
    "unit",
    "kg",
    "100g",
    "bottle",
    "box",
    "pack",
    "jar",
    "liter",
    "tray",
    "pan",
    "loaf",
    "person",
]
PRODUCT_PRICE_UNITS: tuple[str, ...] = get_args(PriceUnit)
WEIGHED_PRICE_UNITS = ("kg", "100g")
PRODUCT_ORDER_STATUSES = (
    "pending",
    "confirmed",
    "change_proposed",
    "ready",
    "handed",
    "declined",
    "cancelled",
    "expired",
    "no_show",
)
# MEH-4467: nothing was sold: refused, cancelled, lapsed or not collected.
NOT_A_SALE = ("declined", "cancelled", "expired", "no_show")
# MEH-4293 stage 0: a weekly window hands over by pickup or local delivery;
# an order may also be «משלוח לכל הארץ» (shipping), which has no window of its
# own (services/product_order_shipping.py makes its dispatch days). Weekly
# repeats stay window kinds (product_order_repeats CHECK).
WINDOW_FULFILMENTS = ("pickup", "delivery")
PRODUCT_ORDER_FULFILMENTS = (*WINDOW_FULFILMENTS, "shipping")
# MEH-4293: how many business days a parcel travels, as the business states it.
SHIPPING_TRANSIT_DAYS_MAX = 14
PRODUCT_ORDER_PAYMENT_STATUSES = ("direct_to_business",)
# MEH-4200: who wrote the order — the buyer on the site, or the business itself
# (an order it took by phone, WhatsApp or at the stall). An owner order is
# born confirmed and owes the buyer no message (product_order_outbox).
PRODUCT_ORDER_SOURCES = ("site", "owner")
# MEH-4575: where a site order came from, when the link said so (`?src=` on
# the business page link, or the page that sent the buyer): a QR at the
# stall, the business's WhatsApp, Instagram, Facebook. NULL = not known.
PRODUCT_ORDER_CHANNELS = ("qr", "wa", "ig", "fb")
PRODUCT_ORDER_ACTORS = ("customer", "business", "admin", "system")
PRODUCT_ORDER_MAX_QTY_PER_ITEM = 99
LINE_NOTE_MAX = 140  # MEH-4073: «בלי כוסברה», one short line
PRODUCT_ORDER_MAX_CUTOFF_HOURS = 168
PRODUCT_ORDER_DEFAULT_CUTOFF_HOURS = 24
# MEH-3262: how long one pickup/delivery slot is, and how early an order must
# be sent. Mirrored by the CHECKs of revision e6b9d4f1a2c7.
PRODUCT_ORDER_SLOT_MINUTES = (30, 60, 120)
PRODUCT_ORDER_DEFAULT_SLOT_MINUTES = 60
PRODUCT_ORDER_MAX_LEAD_HOURS = 168
PRODUCT_ORDER_DEFAULT_LEAD_HOURS = 24
# MEH-4012: how a buyer picks the moment. «slots» = an hour cut from the
# windows (slot_minutes); «day» = a day only, the hour agreed with the business
# when it confirms (product_orders.handover_start/end). A column of its own, not
# a slot_minutes value, so switching back restores her slot length.
PRODUCT_ORDER_TIME_MODES = ("slots", "day")
# MEH-4012: how many Israel days ahead a business takes orders (its choice);
# a long product lead can still widen it (services/product_order_slots).
PRODUCT_ORDER_HORIZON_MIN_DAYS = 14
PRODUCT_ORDER_HORIZON_MAX_DAYS = 60
# Four windows a day, seven days: more than any real week needs, and the
# bound that keeps the table from growing without limit (MEH-3022).
# MEH-3932: the most days ahead a product can ask to be ordered
# (products.lead_days, CHECK 1..30 since MEH-4012). The slot horizon grows
# with the longest lead on the menu (services/product_order_slots.horizon_days),
# so even 30 still leaves a week of days to choose from.
PRODUCT_LEAD_DAYS_MAX = 30
PRODUCT_ORDER_MAX_WINDOWS = 28
# MEH-3263: an order someone is still waiting on. The partial unique index on
# pickup codes (revision f7c1a5e9b3d2) covers the last two.
PRODUCT_ORDER_OPEN_STATUSES = ("pending", "change_proposed", "confirmed", "ready")
PRODUCT_ORDER_CODE_STATUSES = ("confirmed", "ready")
PRODUCT_ORDER_MAX_LINES = 30
# MEH-3296: the messages an order sends, and how each one ends.
PRODUCT_ORDER_NOTICE_KINDS = (
    "new_order",  # to the business: a request came in
    "business_reminder",  # to the business: still unanswered after 4 active hours
    "confirmed",  # to the buyer
    "change_proposed",  # to the buyer
    "closed",  # to the buyer: declined, cancelled by the business, or expired
    "buyer_cancelled",  # to the business
    "day_before",  # to the buyer: tomorrow's hand-over
    "review_request",  # to the buyer, by email: a day after the hand-over (MEH-3624)
    "received",  # to the buyer: her order went out (MEH-4066, MEH-4467)
    "closed_email",  # to the buyer, by email: the «closed» news (MEH-4066)
    "ready_email",  # to the buyer, by email: the business marked it ready (MEH-4113)
    "ready",  # to the buyer, by WhatsApp: the same moment, every buyer (MEH-4113)
    "buyer_cant_come",  # to the business, by email: «לא מסתדר לי» (Sapir 16/12)
    "day_of",  # to the buyer, on pickup day, only if she has not answered (MEH-4772)
    # MEH-4467, all by email:
    "change_accepted",  # to the business: the buyer accepted its change or price
    "expired",  # to the business: cancelled because it did not answer in time
    "change_unanswered",  # to the business: the buyer did not answer its change
    "change_email",  # to the buyer: the «change» WhatsApp could not reach her
    "no_show_email",  # to the buyer, by email: marked «לא הגיע» (MEH-3180)
    "buyer_thanks",  # to the business, by email: a private thank-you (MEH-4867)
    "late_email",  # to the buyer, by email: the business runs late (MEH-4035)
    "items_removed",  # to the buyer, by email: a product ran out and came off
)
# MEH-3180: what the buyer may say happened with her order.
PRODUCT_ORDER_BUYER_ANSWERS = ("came", "received", "not_received", "paid_more")
PRODUCT_ORDER_NOTICE_CHANNELS = ("whatsapp", "email")
PRODUCT_ORDER_NOTICE_STATUSES = ("pending", "sent", "failed", "skipped")


# MEH-4390: a custom request («בקשה להזמנה אישית») — how many guests it is
# for, and how many days ahead the business needs (the revision repeats them).
CUSTOM_REQUEST_MAX_GUESTS = 500
CUSTOM_REQUEST_DEFAULT_LEAD_DAYS = 3
CUSTOM_REQUEST_MAX_LEAD_DAYS = 30

# «כרטיסייה ללקוחות»: how many orders fill a card, and how long the gift's
# text may be (revision e7a2c5f9b1d4 repeats them).
PUNCH_CARD_MIN_NEEDED = 2
PUNCH_CARD_MAX_NEEDED = 20
PUNCH_CARD_REWARD_MAX = 80

# MEH-3216: the CHECK on business_id_number (the revision repeats it).
BUSINESS_ID_PATTERN = "^[0-9]{9}$"


class ProducerOrderSettings(Base):
    """One row per business: whether it takes orders on its page, and how.

    No row means ordering is OFF, and so does `enabled = false` — a business
    that never opened the settings screen and one that switched ordering off
    look the same to a buyer. Ordering is opt-in per business (Sapir, 14/11).

    `alcohol_licensed` is written by an admin only; the owner route never
    accepts it. Without it a product flagged `contains_alcohol` is display-only.

    A table of its own rather than seven more columns on `producers`: the
    listing and map queries load `producers` on every request and none of them
    needs these.
    """

    __tablename__ = "producer_order_settings"
    __table_args__ = (
        CheckConstraint(
            "cancel_cutoff_hours >= 0 AND cancel_cutoff_hours <= "
            f"{PRODUCT_ORDER_MAX_CUTOFF_HOURS}",
            name="producer_order_settings_cutoff_check",
        ),
        CheckConstraint(
            "auto_confirm_slot_cap IS NULL OR auto_confirm_slot_cap >= 1",
            name="producer_order_settings_slot_cap_check",
        ),
        CheckConstraint(
            "min_order_agorot IS NULL OR min_order_agorot >= 0",
            name="producer_order_settings_min_order_check",
        ),
        CheckConstraint(
            "slot_minutes IN ({})".format(
                ", ".join(str(m) for m in PRODUCT_ORDER_SLOT_MINUTES)
            ),
            name="producer_order_settings_slot_minutes_check",
        ),
        CheckConstraint(
            "lead_time_hours >= 0 AND lead_time_hours <= "
            f"{PRODUCT_ORDER_MAX_LEAD_HOURS}",
            name="producer_order_settings_lead_time_check",
        ),
        CheckConstraint(
            "punch_card_needed BETWEEN "
            f"{PUNCH_CARD_MIN_NEEDED} AND {PUNCH_CARD_MAX_NEEDED}",
            name="producer_order_settings_punch_needed_check",
        ),
        CheckConstraint(
            "punch_card_started_at IS NULL OR "
            "(punch_card_needed IS NOT NULL AND punch_card_reward IS NOT NULL)",
            name="producer_order_settings_punch_whole_check",
        ),
        CheckConstraint(
            check_in("time_mode", PRODUCT_ORDER_TIME_MODES),
            name="producer_order_settings_time_mode_check",
        ),
        CheckConstraint(
            f"horizon_days >= {PRODUCT_ORDER_HORIZON_MIN_DAYS} AND "
            f"horizon_days <= {PRODUCT_ORDER_HORIZON_MAX_DAYS}",
            name="producer_order_settings_horizon_check",
        ),
        # MEH-3216: nine digits or nothing (the route normalises the input).
        CheckConstraint(
            f"business_id_number IS NULL OR business_id_number ~ '{BUSINESS_ID_PATTERN}'",
            name="producer_order_settings_business_id_check",
        ),
        CheckConstraint(
            f"custom_lead_days >= 1 AND custom_lead_days <= {CUSTOM_REQUEST_MAX_LEAD_DAYS}",
            name="producer_order_settings_custom_lead_days_check",
        ),
        # MEH-4293 stage 0 (revision e5c1a7f3b9d4).
        CheckConstraint(
            "(shipping_fee_agorot IS NULL OR shipping_fee_agorot >= 0) AND "
            "(shipping_free_above_agorot IS NULL OR shipping_free_above_agorot > 0)",
            name="producer_order_settings_shipping_money_check",
        ),
        CheckConstraint(
            "shipping_transit_days IS NULL OR (shipping_transit_days >= 1 AND "
            f"shipping_transit_days <= {SHIPPING_TRANSIT_DAYS_MAX})",
            name="producer_order_settings_shipping_days_check",
        ),
    )

    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        primary_key=True,
    )
    enabled: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    auto_confirm: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    auto_confirm_slot_cap: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Refs MEH-4467: with auto_confirm off, the weeks of a weekly order the
    # business approved once are approved by themselves (product_order_repeat).
    auto_confirm_repeats: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    cancel_cutoff_hours: Mapped[int] = mapped_column(
        Integer,
        default=PRODUCT_ORDER_DEFAULT_CUTOFF_HOURS,
        nullable=False,
        server_default=text(str(PRODUCT_ORDER_DEFAULT_CUTOFF_HOURS)),
    )
    shabbat_observant: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    min_order_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    slot_minutes: Mapped[int] = mapped_column(
        Integer,
        default=PRODUCT_ORDER_DEFAULT_SLOT_MINUTES,
        nullable=False,
        server_default=text(str(PRODUCT_ORDER_DEFAULT_SLOT_MINUTES)),
    )
    lead_time_hours: Mapped[int] = mapped_column(
        Integer,
        default=PRODUCT_ORDER_DEFAULT_LEAD_HOURS,
        nullable=False,
        server_default=text(str(PRODUCT_ORDER_DEFAULT_LEAD_HOURS)),
    )
    alcohol_licensed: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-4012: «יום שלם, השעה בתיאום» and how far ahead orders are taken.
    time_mode: Mapped[str] = mapped_column(
        String(10), default="slots", nullable=False, server_default=text("'slots'")
    )
    horizon_days: Mapped[int] = mapped_column(
        SmallInteger,
        default=PRODUCT_ORDER_HORIZON_MIN_DAYS,
        nullable=False,
        server_default=text(str(PRODUCT_ORDER_HORIZON_MIN_DAYS)),
    )
    # MEH-3216: «מספר עוסק או ח״פ», shown to buyers on the order form. Without
    # it the business cannot switch ordering on (schemas/product_orders.py)
    # and takes_orders() answers no.
    business_id_number: Mapped[str | None] = mapped_column(String(9), nullable=True)
    # MEH-4390: the business takes custom requests («בקשה להזמנה אישית») on
    # its page, at least `custom_lead_days` days ahead. Off by default.
    custom_requests: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    custom_lead_days: Mapped[int] = mapped_column(
        SmallInteger,
        default=CUSTOM_REQUEST_DEFAULT_LEAD_DAYS,
        nullable=False,
        server_default=text(str(CUSTOM_REQUEST_DEFAULT_LEAD_DAYS)),
    )
    # MEH-4293 stage 0: «משלוח לכל הארץ» by post or courier, for the products
    # marked `ships`. Offered only while on AND a fee is set (0 = free); the
    # fee is waived at or above `shipping_free_above_agorot`. Transit days are
    # what the buyer is told after the parcel leaves. No carrier API: the
    # business sends it herself (MEH-4293 steps 1-6 are the courier link).
    shipping_enabled: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    shipping_fee_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    shipping_free_above_agorot: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    shipping_transit_days: Mapped[int | None] = mapped_column(
        SmallInteger, nullable=True
    )
    # Sapir 26/12/2026: «כרטיסייה ללקוחות» — a gift after `needed` orders. On =
    # started and not stopped. Written only by services/product_order_punch.py.
    punch_card_needed: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    punch_card_reward: Mapped[str | None] = mapped_column(
        String(PUNCH_CARD_REWARD_MAX), nullable=True
    )
    punch_card_started_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    punch_card_stopped_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # [[off, on], …] in ISO UTC: orders handed while it was off never count.
    punch_card_off_spans: Mapped[Any | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )
    # [[until, gift], …], oldest first: a full card keeps the gift it was promised.
    punch_card_past_rewards: Mapped[Any | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )

    producer = relationship("Producer")


class ProducerOrderWindow(UpdatedAt, Base):
    """One weekly window in which a business hands orders over.

    `producers.opening_hours` is free text and cannot yield a time slot, so
    the business states its ordering windows here: a weekday, a start and an
    end on the Israel clock, and whether the window is for pickup or delivery.
    services/product_order_slots.py cuts these into concrete slots.

    `weekday` is 0 = Sunday ... 6 = Saturday — the convention of
    `producers.order_window` and lib/order-window-status.js, NOT `date.weekday()`.

    Not the same fact as `producers.order_window` (when the owner ANSWERS
    orders, MEH-1543): a row here is when she HANDS one over. A date closed in
    `producers.special_hours` and her vacation close this axis too
    (services/product_order_slots.py::ClosedDays).

    Written only as a whole list (PUT replaces every row of the business),
    capped at PRODUCT_ORDER_MAX_WINDOWS by the request schema.
    """

    __tablename__ = "producer_order_windows"
    __table_args__ = (
        CheckConstraint(
            "weekday >= 0 AND weekday <= 6", name="producer_order_windows_weekday_check"
        ),
        CheckConstraint(
            "end_time > start_time", name="producer_order_windows_time_check"
        ),
        CheckConstraint(
            check_in("fulfilment", WINDOW_FULFILMENTS),
            name="producer_order_windows_fulfilment_check",
        ),
        # MEH-4157: a pickup window may name a point, a delivery window a
        # zone; never both, never crossed.
        CheckConstraint(
            "(location_id IS NULL OR fulfilment = 'pickup') AND "
            "(zone_name IS NULL OR fulfilment = 'delivery')",
            name="producer_order_windows_place_check",
        ),
        Index("ix_producer_order_windows_producer_id", "producer_id"),
        Index("ix_producer_order_windows_location_id", "location_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    fulfilment: Mapped[str] = mapped_column(String(10), nullable=False)
    # MEH-4157: the pickup point or delivery zone this window serves; NULL =
    # the business as a whole (every window before MEH-4157). A removed point
    # takes its windows with it.
    location_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_locations.id", ondelete="CASCADE"),
        nullable=True,
    )
    zone_name: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )


class OrderBuyerColumns:
    """MEH-3933: the columns an order and its weekly repeat share (who it is
    for and how it is handed over), declared once. Mixed into ProductOrder
    and ProductOrderRepeat; the DDL of both tables is unchanged."""

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )

    @declared_attr
    def producer_id(cls):  # type: ignore[no-untyped-def]
        return Column(
            UUID(as_uuid=True),
            ForeignKey("producers.id", ondelete="CASCADE"),
            nullable=False,
        )

    @declared_attr
    def user_id(cls):  # type: ignore[no-untyped-def]
        return Column(
            UUID(as_uuid=True),
            ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        )

    customer_name: Mapped[str] = mapped_column(
        String(200), nullable=False
    )  # MEH-4443: as users.name
    customer_phone: Mapped[str] = mapped_column(String(20), nullable=False)
    fulfilment: Mapped[str] = mapped_column(String(10), nullable=False)

    # MEH-4157: the pickup point or delivery zone the order is for. The
    # order outlives the point: a removed point leaves the order, without its id.
    @declared_attr
    def pickup_location_id(cls):  # type: ignore[no-untyped-def]
        return Column(
            UUID(as_uuid=True),
            ForeignKey("producer_locations.id", ondelete="SET NULL"),
            nullable=True,
        )

    delivery_zone_name: Mapped[str | None] = mapped_column(String(40), nullable=True)


class ProductOrder(OrderBuyerColumns, Base):
    """One buyer's order request to one business.

    Money is integers in agorot. `estimated_total_agorot` is what the buyer saw
    when she sent the request; `final_total_agorot` is set by the business at
    confirmation (weighed goods) and is the figure a commission is computed on.

    `user_id` is nullable and SET NULL: a guest orders with a verified phone
    and no account (Sapir, 14/11), and deleting an account must not delete the
    business's record of what it handed over.
    """

    __tablename__ = "product_orders"
    __table_args__ = (
        CheckConstraint(
            check_in("status", PRODUCT_ORDER_STATUSES),
            name="product_orders_status_check",
        ),
        CheckConstraint(
            check_in("fulfilment", PRODUCT_ORDER_FULFILMENTS),
            name="product_orders_fulfilment_check",
        ),
        CheckConstraint(
            "(pickup_location_id IS NULL OR fulfilment = 'pickup') AND "
            "(delivery_zone_name IS NULL OR fulfilment = 'delivery')",
            name="product_orders_place_check",
        ),
        # MEH-4443: the largest length the API accepts (revision 87f92b7a76b5).
        CheckConstraint("char_length(note) <= 500", name="ck_product_orders_note_len"),
        CheckConstraint(
            "char_length(proposal_note) <= 500",
            name="ck_product_orders_proposal_note_len",
        ),
        Index("ix_product_orders_pickup_location_id", "pickup_location_id"),
        CheckConstraint(
            check_in("payment_status", PRODUCT_ORDER_PAYMENT_STATUSES),
            name="product_orders_payment_status_check",
        ),
        CheckConstraint(
            "estimated_total_agorot >= 0 AND delivery_fee_agorot >= 0 AND "
            "(final_total_agorot IS NULL OR final_total_agorot >= 0)",
            name="product_orders_amounts_check",
        ),
        CheckConstraint("slot_end > slot_start", name="product_orders_slot_check"),
        # MEH-4012: the hour agreed for a day order, both ends or neither.
        CheckConstraint(
            "(handover_start IS NULL AND handover_end IS NULL) OR "
            "(handover_start IS NOT NULL AND handover_end > handover_start)",
            name="product_orders_handover_check",
        ),
        CheckConstraint(
            check_in("source", PRODUCT_ORDER_SOURCES),
            name="product_orders_source_check",
        ),
        CheckConstraint(
            check_in("channel", PRODUCT_ORDER_CHANNELS),
            name="product_orders_channel_check",
        ),
        CheckConstraint(
            # MEH-4467: the shape and not the list (app/data/site_languages.py),
            # so a new language needs no migration.
            "buyer_locale ~ '^[a-z]{2}$'",
            name="product_orders_buyer_locale_check",
        ),
        CheckConstraint(
            "pickup_code IS NULL OR pickup_code ~ '^[0-9]{4}$'",
            name="product_orders_pickup_code_check",
        ),
        # MEH-4390: guests is the custom request's, and a custom request has it.
        CheckConstraint(
            "(is_custom AND guests IS NOT NULL AND guests BETWEEN 1 AND "
            f"{CUSTOM_REQUEST_MAX_GUESTS}) OR (NOT is_custom AND guests IS NULL)",
            name="product_orders_custom_guests_check",
        ),
        CheckConstraint(
            check_in("buyer_answer", PRODUCT_ORDER_BUYER_ANSWERS),
            name="product_orders_buyer_answer_check",
        ),
        CheckConstraint(
            "(buyer_answer IS NULL) = (buyer_answer_at IS NULL)",
            name="product_orders_buyer_answer_dated",
        ),
        Index("ix_product_orders_producer_status", "producer_id", "status"),
        Index("ix_product_orders_user_id", "user_id"),
        Index("ix_product_orders_customer_phone", "customer_phone"),
        Index("ix_product_orders_expires_at", "expires_at"),
        Index("ix_product_orders_producer_slot", "producer_id", "slot_start"),
        # MEH-3263: the business types four digits at the counter, so a code
        # is unique among the orders it can still hand over — and free to be
        # reused once an order is closed (10,000 codes would otherwise run out).
        Index(
            "uq_product_orders_open_pickup_code",
            "producer_id",
            "pickup_code",
            unique=True,
            postgresql_where=text("status IN ('confirmed', 'ready')"),
        ),
        Index(
            "uq_product_orders_idempotency_key",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
        Index(
            "uq_product_orders_status_token_hash",
            "status_token_hash",
            unique=True,
            postgresql_where=text("status_token_hash IS NOT NULL"),
        ),
        CheckConstraint(
            "proposed_total_agorot >= 0",
            name="ck_product_orders_amounts",
        ),
        CheckConstraint(
            "runs_out IS NULL OR runs_out IN ('replace', 'ask')",
            name="product_orders_runs_out_check",
        ),
        # MEH-4876: a gift has a phone to arrange the delivery on.
        CheckConstraint(
            "(gift_recipient_name IS NULL) = (gift_recipient_phone IS NULL) AND "
            "(gift_message IS NULL OR gift_recipient_name IS NOT NULL)",
            name="product_orders_gift_check",
        ),
        CheckConstraint(
            "prepay_timing IS NULL OR prepay_timing IN ('advance', 'deposit', 'counter')",
            name="product_orders_prepay_timing_check",
        ),
    )

    # id, producer_id, user_id, customer_name, customer_phone, fulfilment:
    # OrderBuyerColumns.
    delivery_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-4180: the place as it read when the order was made («label,
    # address, city», or the zone's name), kept when the point is removed.
    place_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    slot_start: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    slot_end: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    # MEH-4012: a day order («השעה בתיאום»). slot_start/end stay the day's
    # span, so the per-day cap, stock and repeats keep matching on them; the
    # hour the business agreed when confirming lives in handover_start/end
    # (naive UTC), and every message prefers it.
    time_coordinated: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    handover_start: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    handover_end: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-4035: the hand-over's start before the business said it runs late;
    # NULL = never late. The new time itself is handover_start/end, on an hour
    # order too. Written once (a second delay keeps the first), only by
    # services/product_order_late.py.
    late_from_start: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-4876: an order sent as a gift: who receives it, the phone to arrange
    # the delivery on, and a greeting. NULL name = not a gift. Nothing is ever
    # sent to this phone, and the buyer's page shows the name only.
    # Caps: schemas/product_order_gift.py. Erased by product_order_privacy.
    gift_recipient_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    gift_recipient_phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    gift_message: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # MEH-4875: what the buyer wants when a product runs out; NULL = take it off.
    runs_out: Mapped[str | None] = mapped_column(String(10), nullable=True)
    estimated_total_agorot: Mapped[int] = mapped_column(Integer, nullable=False)
    final_total_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    delivery_fee_agorot: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False, server_default=text("0")
    )
    status: Mapped[str] = mapped_column(
        String(20), default="pending", nullable=False, server_default=text("'pending'")
    )
    payment_status: Mapped[str] = mapped_column(
        String(30),
        default="direct_to_business",
        nullable=False,
        server_default=text("'direct_to_business'"),
    )
    pickup_code: Mapped[str | None] = mapped_column(CHAR(4), nullable=True)
    age_declared: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    expires_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-4858: the first time the owner's or staff's board showed this order
    # while it was still pending (never an admin). The buyer's page reads only
    # whether it is set: «בית העסק ראה את הבקשה».
    seen_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    handed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3263. `status_token_hash` is sha256 of the token the buyer got once
    # at creation — a guest's only credential for her order, never stored in
    # the clear. `idempotency_key` is chosen by the client per attempt, so a
    # double tap or a retry after a lost answer creates one order.
    status_token_hash: Mapped[str | None] = mapped_column(CHAR(64), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    delivery_city: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # What the business proposed while the order is `change_proposed`: a new
    # slot, a new total, or both, with a note. Cleared when the buyer accepts.
    proposed_slot_start: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    proposed_slot_end: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    proposed_total_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    proposal_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-4038: the business's private note on this order («אלרגיה לאגוזים»).
    # DO NOT add it to a buyer view or a message — business_view only
    # (services/product_order_views.py); tests/test_meh4038_owner_notes.py.
    owner_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # MEH-3933: the weekly repeat this order came from or started; NULL = a
    # one-off. SET NULL: deleting a repeat keeps its orders.
    repeat_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_order_repeats.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # MEH-3962: when the business marked that the buyer paid it; NULL = not
    # marked. The business's own record, not a payment: the money goes from
    # the buyer to the business directly (`payment_status`, ADR-042 §5).
    # Written only by services/product_order_paid.py.
    paid_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # Sapir 24/12/2026: how the order is paid, as the business had it set when
    # it took the order on (models/rescue.RESERVATION_TIMINGS). NULL = not
    # taken on, or before the column. Written only by product_order_state.
    prepay_timing: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # Sapir 15/12/2026: when the buyer tapped «אני מגיע/ה לאסוף» on the
    # day-before WhatsApp; NULL = no confirmation. Written once, only by
    # services/product_order_arrival.py. Not a status: the order stays where
    # it was, and the business reads it as «אישרו בוואטסאפ שיגיעו לאסוף».
    arrival_confirmed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # Sapir 16/12/2026: when a reminder with the buttons (v3 / v4) was
    # accepted by Meta; NULL = never asked. The card's «עוד לא ענו» reads it.
    # Written only by services/product_order_outbox.py.
    arrival_asked_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # Sapir 16/12/2026: when the buyer tapped «לא מסתדר לי» (v4); NULL = never.
    # Not a cancel: the business is emailed and decides. Written only by
    # services/product_order_arrival.py.
    arrival_cant_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3180: what the buyer says happened, one of
    # PRODUCT_ORDER_BUYER_ANSWERS, and when; both NULL = she said nothing.
    # Written by services/product_order_buyer_answer.py. Not a status.
    buyer_answer: Mapped[str | None] = mapped_column(String(20), nullable=True)
    buyer_answer_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-4867: when the buyer sent the business a private thank-you for an
    # order she received; NULL = she did not. Never shown on the public site.
    # Written only by services/product_order_thanks.py.
    thanked_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # Sapir 26/12/2026: on the order that filled a punch card, when the business
    # handed the gift over. Written only by services/product_order_punch.py.
    punch_gift_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-4200: "site" (the buyer sent it) or "owner" (the business added an
    # order it took elsewhere). Written once, by product_order_create.
    source: Mapped[str] = mapped_column(
        String(10), default="site", nullable=False, server_default=text("'site'")
    )
    # MEH-2109: the AI app the buyer ordered through (its client name, e.g.
    # "Claude"), NULL for an order from the site itself. Not a new `source`
    # value on purpose: source == "site" gates the buyer caps and the
    # no-show block (services/product_order_create.py), which must hold here.
    via_app: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # MEH-4575: PRODUCT_ORDER_CHANNELS or NULL; only on a buyer's own order
    # (source "site"), written once by product_order_create. Read by the
    # owner's «סיכום החודש» (services/product_order_month_report.py).
    channel: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # MEH-4467: which site she ordered on. Only her own emails and the link to
    # her order page read it (services/product_order_copy_en.py); the business
    # is always written to in Hebrew. NULL on an order the business added.
    buyer_locale: Mapped[str | None] = mapped_column(String(2), nullable=True)
    # MEH-4900: the business's cancel_cutoff_hours when the order was sent.
    # NULL on older orders (services/product_order_actions.py::cutoff_for).
    cancel_cutoff_hours: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # MEH-4390: a custom request («בקשה להזמנה אישית»): no lines, the buyer's
    # text in `note`, priced only by a proposal the buyer accepts
    # (services/product_order_actions.py). The photo is the buyer's own upload.
    is_custom: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    guests: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    inspiration_image_url: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )
    # MEH-4467: what «נגמר» took off this order, oldest first:
    # [{"name": str, "variant_name": str | None, "qty": int, "price_unit": str}].
    # NULL = nothing. Written only by services/product_order_sold_out.py; the
    # lines themselves are gone, and the buyer's page and email read this.
    removed_items: Mapped[Any | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )

    producer = relationship("Producer")
    user = relationship("User", foreign_keys="ProductOrder.user_id")
    repeat = relationship("ProductOrderRepeat")  # MEH-3933
    items = relationship(
        "ProductOrderItem",
        back_populates="order",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    events = relationship(
        "ProductOrderEvent",
        back_populates="order",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ProductOrderEvent.created_at",
    )


class ProductOrderItem(CreatedAt, UpdatedAt, Base):
    """One line of an order, with the product's name and price COPIED at order
    time.

    The copy is the point: the business may rename the product or change its
    price tomorrow, and the order must still say what the buyer agreed to.
    `product_id` is SET NULL for the same reason — deleting a product does not
    rewrite the orders that contained it.
    """

    __tablename__ = "product_order_items"
    __table_args__ = (
        CheckConstraint(
            f"qty >= 1 AND qty <= {PRODUCT_ORDER_MAX_QTY_PER_ITEM}",
            name="product_order_items_qty_check",
        ),
        CheckConstraint(
            "unit_price_agorot >= 0", name="product_order_items_price_check"
        ),
        CheckConstraint(
            check_in("price_unit", PRODUCT_PRICE_UNITS),
            name="product_order_items_price_unit_check",
        ),
        Index("ix_product_order_items_order_id", "order_id"),
        Index("ix_product_order_items_product_id", "product_id"),
        # MEH-3617: deleting a variant (or its product) SETs NULL here.
        Index("ix_product_order_items_variant_id", "variant_id"),
        # MEH-3962 (revision fd1da04f4c60): a unit's cost, 0..10,000 in the major unit.
        CheckConstraint(
            "unit_materials_agorot >= 0 AND unit_materials_agorot <= 1000000",
            name="product_order_items_unit_materials_agorot_check",
        ),
        CheckConstraint(
            "unit_labour_agorot >= 0 AND unit_labour_agorot <= 1000000",
            name="product_order_items_unit_labour_agorot_check",
        ),
        CheckConstraint(
            "discount_agorot >= 0", name="product_order_items_discount_check"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    product_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("products.id", ondelete="SET NULL"),
        nullable=True,
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    unit_price_agorot: Mapped[int] = mapped_column(Integer, nullable=False)
    price_is_estimate: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    price_unit: Mapped[str] = mapped_column(
        String(10), default="unit", nullable=False, server_default=text("'unit'")
    )
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    contains_alcohol: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-3617: the chosen size or flavour. The name is a snapshot, like
    # `name`: a later rename or delete of the variant leaves the order as sent.
    variant_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_variants.id", ondelete="SET NULL"),
        nullable=True,
    )
    variant_name: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # MEH-4572: the options the buyer picked, copied at order time:
    # [{"group": str, "name": str, "price_agorot": int, "qty": int}]. NULL =
    # none. A copy without "qty" (none were sent) means one.
    # unit_price_agorot already includes their prices.
    options: Mapped[Any | None] = mapped_column(JSONB(none_as_null=True), nullable=True)
    # MEH-4073: the buyer's note on this dish («בלי כוסברה»). Cleared with
    # the order's own note when the buyer deletes her account.
    note: Mapped[str | None] = mapped_column(String(LINE_NOTE_MAX), nullable=True)
    # MEH-3962: what one unit cost the business (materials and packaging, and
    # its own work), copied from the product at ordering like the price, so a
    # later edit of the product does not rewrite «נשאר לכם». Null = unknown:
    # no cost on the product, a size line, or an order from before.
    unit_materials_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    unit_labour_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # «3 ב-100» (revision d8b2f4a6c0e3): what the deal took off this line.
    # The line costs unit_price_agorot * qty - discount_agorot; read it through
    # services/product_multi_buy.line_total_agorot, never by hand.
    discount_agorot: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )

    order = relationship("ProductOrder", back_populates="items")
    product = relationship("Product")


class ProductOrderEvent(UpdatedAt, Base):
    """The append-only log of an order's status changes.

    One row per transition: from what, to what, who did it and when. It is what
    answers «the business says it confirmed, the buyer says it never did».
    """

    __tablename__ = "product_order_events"
    __table_args__ = (
        CheckConstraint(
            check_in("to_status", PRODUCT_ORDER_STATUSES),
            name="product_order_events_to_status_check",
        ),
        CheckConstraint(
            check_in("actor", PRODUCT_ORDER_ACTORS),
            name="product_order_events_actor_check",
        ),
        # MEH-4443: the largest length the API accepts (revision 87f92b7a76b5).
        CheckConstraint(
            "char_length(note) <= 500", name="ck_product_order_events_note_len"
        ),
        Index("ix_product_order_events_order_id", "order_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    from_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    to_status: Mapped[str] = mapped_column(String(20), nullable=False)
    actor: Mapped[str] = mapped_column(String(10), nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )

    order = relationship("ProductOrder", back_populates="events")


class ProductOrderPhoneCode(UpdatedAt, Base):
    """A one-time code sent to a buyer's phone before she can order.

    Six digits, ten minutes, five wrong tries, single use. Only an HMAC of the
    code is stored (services/product_order_phone.py), so a database read does
    not reveal a live code. `phone` is the canonical MSISDN ("9725...").

    Rows are short-lived and bounded by the send limits: per phone and per day
    overall, both counted here in the table.
    """

    __tablename__ = "product_order_phone_codes"
    __table_args__ = (
        Index("ix_product_order_phone_codes_phone_created", "phone", "created_at"),
        Index("ix_product_order_phone_codes_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    code_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    attempts: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False, server_default=text("0")
    )
    used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )


class OutboxRowColumns:
    """The delivery columns every order-message outbox row carries: whether it
    went out, when it is due, how often it was tried. MEH-4424: shared by
    product_order_notifications and product_order_destination_deliveries
    (models/order_destinations.py), so the two lanes cannot drift apart."""

    # Named `outcome`, not `status`: only an order has a status, and only
    # product_order_state writes it (the single-writer probe reads `.status`).
    outcome: Mapped[str] = mapped_column(
        String(10), default="pending", nullable=False, server_default=text("'pending'")
    )
    send_after: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    attempts: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False, server_default=text("0")
    )
    # A short code, never a message body or an address: "unconfigured",
    # "provider", "no_address", "stale", "quota" (held until the plan's daily
    # emails are back).
    last_error: Mapped[str | None] = mapped_column(String(20), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )


class ProductOrderNotification(UpdatedAt, OutboxRowColumns, Base):
    """One message an order owes someone, written in the same transaction as
    the status move that caused it (services/product_order_outbox.py).

    A row is the promise; the dispatcher keeps it. `send_after` holds a
    reminder until its time, and holds any message to a Shabbat-observant
    business until the rest window ends. One row per (order, kind, channel):
    a message is never owed twice.
    """

    __tablename__ = "product_order_notifications"
    __table_args__ = (
        CheckConstraint(
            check_in("kind", PRODUCT_ORDER_NOTICE_KINDS),
            name="product_order_notifications_kind_check",
        ),
        CheckConstraint(
            check_in("channel", PRODUCT_ORDER_NOTICE_CHANNELS),
            name="product_order_notifications_channel_check",
        ),
        CheckConstraint(
            check_in("outcome", PRODUCT_ORDER_NOTICE_STATUSES),
            name="product_order_notifications_outcome_check",
        ),
        Index(
            "uq_product_order_notifications_once",
            "order_id",
            "kind",
            "channel",
            unique=True,
        ),
        Index(
            "ix_product_order_notifications_due",
            "send_after",
            postgresql_where=text("outcome = 'pending'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    channel: Mapped[str] = mapped_column(String(10), nullable=False)
