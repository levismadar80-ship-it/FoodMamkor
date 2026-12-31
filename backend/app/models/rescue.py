"""
Module:    models/rescue
Purpose:   The rescue-bags pilot: offers, orders, reviews and the typical
           items a business lists for its bags.
Does NOT:  Take or record any payment; the buyer pays at the counter.
Split out of models/models.py (MEH-3269); the code is moved verbatim and
every name is still importable from app.models.models.
"""

import uuid
from sqlalchemy import (
    Boolean,
    CHAR,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import relationship
from app.models.utc_datetime import UpdatedAt, UtcDateTime, check_in
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
from typing import Any
import datetime as dt


# MEH-2644: the statuses a rescue bag offer and a reservation can hold. One
# list each, mirrored by the DB CHECKs in Alembic revision a1c9f3e8d204 — a new
# status means a new revision AND an entry here, never one without the other
# (the SAVED_ITEM_TYPES precedent, models.py:1384).
#
# `paid` is deliberately absent from RESCUE_ORDER_STATUSES: the 03/11 pilot has
# no payment at all (buyers pay the business at the counter), so an order can
# never be in it. Re-adding it is an expand-phase CHECK widening, not a rewrite.
RESCUE_OFFER_STATUSES = ("active", "cancelled")
RESCUE_ORDER_STATUSES = ("reserved", "handed", "no_show", "cancelled")

# Pilot caps, held at the database by the CHECKs below as well as in the
# chunk-2 validators: at most 20 bags in one offer, at most 2 per buyer.
RESCUE_MAX_QTY_PER_OFFER = 20
RESCUE_MAX_QTY_PER_ORDER = 2
# MEH-3897: how a reservation (a bag or a group-buy join) is paid, stored when
# it is made, or an order's when the business confirms it. "advance" /
# "deposit" = ahead, by the business's link or without one, "counter" = at pickup. Read by schemas/payment_link.py.
RESERVATION_TIMINGS = ("advance", "deposit", "counter")
# MEH-4421: why a single item (or a bag) is up for grabs today — the tag
# «הזמנה בוטלה» / «נשאר מהיום» / «הכנו יותר מדי». The business picks one from
# this closed list; it is never free text, so nothing says «בוטל» unless the
# business chose it. Mirrored by rescue_offers_reason_check.
RESCUE_REASONS = ("cancelled_order", "leftover", "made_extra")
# «מה היה בסל?» on the rating form, form order. The API takes any text, so the
# business is shown only these (MEH-4467).
RESCUE_CONTENT_TAGS = ("bread", "pastry", "vegetables", "dairy", "cooked", "other")
# MEH-4421: at most this many single items at one pickup point on one day,
# on top of the one bag (MEH-3022: nothing grows without bound).
RESCUE_MAX_ITEMS_PER_POINT_DAY = 10


class RescueOffer(UpdatedAt, Base):
    """MEH-2644 — one day's rescue bags at one physical pickup point.

    Hangs off `producer_locations`, not `producers`: a bag is collected at a
    place, and chunk 2 refuses a location whose `location_precision` is not
    `exact` (the MEH-829 exception that lets the full address be shown while a
    bag is live). A business with three branches publishes three offers.

    `qty_left` is the live counter. Chunk 2 decrements it under
    `with_for_update` exactly as group_buys.py does (MEH-773); the
    `0 <= qty_left <= qty_total` CHECK is what turns a lost race into a failed
    transaction instead of a negative stock number.

    Money is integer agorot throughout — never Float, never Numeric here: these
    are whole-shekel pilot prices and the frontend formats them.

    `status` carries only active | cancelled. Sold out is `qty_left == 0` and
    finished is `pickup_end` in the past, so neither earns a status value; a
    second owner for a derivable fact is the MEH-271 smell.

    Does NOT: serve anything. No router reads this table until chunk 2, and
              nothing renders it until chunk 4 — the whole feature is behind
              RESCUE_BAGS_ENABLED.
    History:  MEH-2644 (creation, chunk 1/4 of the rescue-bags pilot)
    """

    __tablename__ = "rescue_offers"
    __table_args__ = (
        CheckConstraint(
            check_in("status", RESCUE_OFFER_STATUSES),
            name="rescue_offers_status_check",
        ),
        CheckConstraint(
            f"qty_total >= 1 AND qty_total <= {RESCUE_MAX_QTY_PER_OFFER}",
            name="rescue_offers_qty_total_check",
        ),
        CheckConstraint(
            "qty_left >= 0 AND qty_left <= qty_total",
            name="rescue_offers_qty_left_check",
        ),
        CheckConstraint("price_agorot >= 0", name="rescue_offers_price_check"),
        CheckConstraint(
            "pickup_end > pickup_start", name="rescue_offers_pickup_window_check"
        ),
        CheckConstraint(
            "qty_donated >= 0 AND qty_donated <= qty_total",
            name="rescue_offers_qty_donated_check",
        ),
        Index("ix_rescue_offers_location_date", "producer_location_id", "date"),
        # MEH-4421: a reason only from the closed list.
        CheckConstraint(
            "reason IS NULL OR " + check_in("reason", RESCUE_REASONS),
            name="rescue_offers_reason_check",
        ),
        # MEH-4421: an offer that names a product is a single item, and a
        # single item always carries its own name (the snapshot the buyer saw).
        CheckConstraint(
            "product_id IS NULL OR item_name IS NOT NULL",
            name="rescue_offers_item_product_check",
        ),
        # Without it every product delete seq-scans rescue_offers for SET NULL.
        Index(
            "ix_rescue_offers_product_id",
            "product_id",
            postgresql_where=text("product_id IS NOT NULL"),
        ),
        CheckConstraint(
            "value_min_agorot >= 0 AND value_max_agorot >= 0",
            name="ck_rescue_offers_amounts",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_location_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_locations.id", ondelete="CASCADE"),
        nullable=False,
    )
    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    qty_total: Mapped[int] = mapped_column(Integer, nullable=False)
    qty_left: Mapped[int] = mapped_column(Integer, nullable=False)
    price_agorot: Mapped[int] = mapped_column(Integer, nullable=False)
    value_min_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    value_max_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pickup_start: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    pickup_end: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    cancel_until: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    # MEH-2703: bags the business reports it gave away free after the pickup
    # window — never reserved, or reserved and not collected. Owner-reported;
    # the API caps it at that leftover, the CHECK only at qty_total (the
    # no-show half lives on rescue_orders, out of a row CHECK's reach).
    qty_donated: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    # MEH-2756: when the pickup_start WhatsApp digest of this offer's codes was
    # sent to the business. NULL = not sent, and it is the ONLY duplicate-send
    # guarantee the digest has. Delivery is at-least-once: the send is an
    # outbound HTTP call and the commit follows it, so a failed commit after
    # Meta accepted leaves this NULL and the next tick re-sends. Deliberate —
    # for counter codes a duplicate is cheaper than a miss.
    #
    # Deliberately INTERNAL: no `*Out` schema carries it and no endpoint reads
    # or writes it (ADR-006 R1/R2 — a new column reaches the schema unless it is
    # internal, and this one is). Its only reader and writer is
    # services/rescue_digest.py. A buyer has no use for it and the dashboard
    # shows the codes themselves, not when they were messaged.
    # DO NOT backfill: an existing offer was never digested, which is what NULL
    # says. TIMESTAMPTZ here while pickup_start/pickup_end/created_at above are
    # naive-UTC — deliberate, see the revision docstring and docs/DATA.md.
    codes_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # MEH-4421: a single item instead of a surprise bag. `item_name IS NOT
    # NULL` is the one place that says "this offer is an item" (no kind
    # column: a derivable fact gets no second owner, MEH-271). For an item,
    # value_min/max_agorot hold the product's REGULAR price, copied by the
    # server from products.price_min, never typed by the client: a struck
    # price must be the price it is usually sold at (Supreme Court, 6.2.23).
    # A free-typed item (no product) has no struck price at all (Sapir,
    # 08/12). For a bag the same columns stay an estimate of the contents.
    product_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("products.id", ondelete="SET NULL"),
        nullable=True,
    )
    item_name: Mapped[str | None] = mapped_column(
        String(200), nullable=True
    )  # MEH-4443: as products.name
    item_description: Mapped[str | None] = mapped_column(String(200), nullable=True)
    item_image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    reason: Mapped[str | None] = mapped_column(String(20), nullable=True)

    location = relationship("ProducerLocation")
    product = relationship("Product")
    # passive_deletes defers to the DB ON DELETE CASCADE — without it a
    # db.delete(offer) tries to NULL the NOT NULL orders.offer_id (the MEH-816
    # class, fixed for group_buys in MEH-2503).
    orders = relationship(
        "RescueOrder",
        back_populates="offer",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class RescueNoShowTombstone(UpdatedAt, Base):
    """MEH-3225 — one no-show of a deleted account, so the two-no-shows block
    survives deleting the account. Only a keyed hash of the email
    (services/rescue_no_show.py::email_hash) and the bag's pickup_end: no
    email, name, business or order, and no FK. Kept 30 days from
    ``pickup_end`` (the rule's own window), then deleted by
    services/retention_purge.py."""

    __tablename__ = "rescue_no_show_tombstones"
    __table_args__ = (
        Index("ix_rescue_no_show_tombstones_email_hash", "email_hash"),
        Index("ix_rescue_no_show_tombstones_pickup_end", "pickup_end"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # hex HMAC-SHA256 of the normalised email, keyed with settings.secret_key
    email_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    pickup_end: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )


class RescueOrder(UpdatedAt, Base):
    """MEH-2644 — one buyer's reservation of one offer's bags.

    `pickup_code` is four digits the buyer reads aloud at the counter.
    UNIQUE (offer_id, pickup_code) is what lets the business type 4 digits and
    land on exactly one order. It is unique per OFFER, not globally: two
    businesses may both issue 0431 on the same evening, and a globally unique
    4-digit code would exhaust after 10k rows.

    No `amount_agorot`, no `paid_at`: the 03/11 pilot has no payment. The price
    lives on the offer; the money changes hands at the counter and this table
    never records it.

    `handed_by` is SET NULL, not CASCADE — deleting the staff account that
    handed a bag over must not delete the evidence that it was handed over.

    Does NOT: enforce the two-no-shows-in-30-days block. That gate is chunk 2,
              reading `status` over a window and `User.rescue_no_show_count`.
    History:  MEH-2644 (creation)
    """

    __tablename__ = "rescue_orders"
    __table_args__ = (
        UniqueConstraint("offer_id", "pickup_code", name="uq_rescue_orders_code"),
        CheckConstraint(
            check_in("status", RESCUE_ORDER_STATUSES),
            name="rescue_orders_status_check",
        ),
        CheckConstraint(
            f"qty >= 1 AND qty <= {RESCUE_MAX_QTY_PER_ORDER}",
            name="rescue_orders_qty_check",
        ),
        CheckConstraint(
            "pickup_code ~ '^[0-9]{4}$'", name="rescue_orders_pickup_code_check"
        ),
        CheckConstraint(
            "prepay_timing IS NULL OR "
            + check_in("prepay_timing", RESERVATION_TIMINGS),
            name="rescue_orders_prepay_timing_check",
        ),
        Index("ix_rescue_orders_user_id", "user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    offer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("rescue_offers.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    pickup_code: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="reserved", nullable=False)
    handed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    handed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3897: the business marked the prepay as received (its own Bit /
    # PayBox, MEH-3895 — we never see the money). NULL = not marked.
    paid_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3897: how this reservation is paid, as the business set it when it
    # was made (schemas/payment_link.RESERVATION_TIMINGS). NULL = before the
    # column. DO NOT read the business's current payment_info for a refund
    # when this is set — it is the reservation's own terms.
    prepay_timing: Mapped[str | None] = mapped_column(String(10), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )

    offer = relationship("RescueOffer", back_populates="orders")
    # Two FKs point at `users`, so the join condition has to be spelled out or
    # SQLAlchemy raises AmbiguousForeignKeysError on first use.
    user = relationship("User", foreign_keys=[user_id])
    hander = relationship("User", foreign_keys=[handed_by])
    review = relationship(
        "RescueReview",
        back_populates="order",
        uselist=False,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class RescueReview(UpdatedAt, Base):
    """MEH-2644 — the buyer's review of one collected bag. One per order.

    `contents_tags` / `highlight_tags` are JSONB (not JSON) so a later
    containment query stays cheap, matching producers.order_window
    (models.py:434). The screen writes the contents chips into the first;
    nothing writes the second since MEH-4856.

    Does NOT: hold her rating of the business. Since MEH-4242 the same stars
              and the comment are written to `ProducerReview` (routers/
              reviews.py `review_from_rescue_bag`), which owns the public
              rating; this row keeps what is about the bag. `comment` is set
              only when no business review was written from it.
    History:  MEH-2644 (creation); MEH-4242 (one review system)
    """

    __tablename__ = "rescue_reviews"
    __table_args__ = (
        UniqueConstraint("order_id", name="uq_rescue_reviews_order"),
        CheckConstraint(
            "rating >= 1 AND rating <= 5", name="rescue_reviews_rating_check"
        ),
        # MEH-4443: the largest length the API accepts (revision 87f92b7a76b5).
        CheckConstraint(
            "char_length(comment) <= 500", name="ck_rescue_reviews_comment_len"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("rescue_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    contents_tags: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    highlight_tags: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-4467: the form told her that the business sees this rating without
    # her name. NULL = she was told it «stays with us»; never show it.
    owner_sees: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # MEH-4467: what was in the bag, in her words. For the business only.
    contents_text: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )

    order = relationship("RescueOrder", back_populates="review")


class RescueTypicalItems(Base):
    """MEH-2644 — «בדרך כלל: …», what this business usually packs in a bag.

    One row per business, hence `producer_id` UNIQUE. Keyed on the producer and
    not on a location because what a bakery typically packs does not change
    between its branches.

    `items` is a JSONB list of strings, written once by the chunk-5 editor and
    read by the chunk-4 bag section. NOT NULL with a `[]` default so a read
    never has to distinguish "no row" from "empty list" — only the first.
    History:  MEH-2644 (creation)
    """

    __tablename__ = "rescue_typical_items"
    __table_args__ = (
        UniqueConstraint("producer_id", name="uq_rescue_typical_items_producer"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    items: Mapped[Any] = mapped_column(JSONB, nullable=False, default=list)
    # MEH-2752: the 14-code allergen list this business declares for its bag.
    # NULL = nothing filled; [] is NEVER stored, because an empty list reads as
    # "contains none of them", which is a food-safety claim nobody made.
    # `normalize_allergens` collapses both to None on the way in.
    # Annotated like the products column at models.py:1117 (MEH-2662): mypy
    # --strict reaches this file transitively from app/auth.py and asks for an
    # annotation on a generic ARRAY column (`var-annotated`). The six unannotated
    # ones above are grandfathered in backend/mypy-baseline.txt; a NEW one is
    # annotated rather than added to the baseline.
    allergens: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )

    producer = relationship("Producer")
