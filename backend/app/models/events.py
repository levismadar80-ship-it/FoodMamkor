"""
Module:    models/events
Purpose:   Events, workshops (experiences), their registrations and group
           buys.
Does NOT:  Hold the organiser or the business row (models.py).
Split out of models/models.py (MEH-3269); the code is moved verbatim and
every name is still importable from app.models.models.
"""

import uuid
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import backref, relationship, validates
from app.data.cities import canonical_city
from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import date
from datetime import datetime
from datetime import time
from decimal import Decimal
from sqlalchemy.orm import Mapped, mapped_column
from typing import Any


class Event(UpdatedAt, Base):
    __tablename__ = "events"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    event_date: Mapped[date] = mapped_column(Date, nullable=False)
    event_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    # MEH-2469: optional end time ("09:30–15:00"); end > event_time is
    # enforced in the request schemas + update route, not by a DB CHECK.
    end_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    location: Mapped[str | None] = mapped_column(
        String(300)
    )  # "בחווה שלנו" / full address
    city: Mapped[str | None] = mapped_column(String(100))
    lat: Mapped[float | None] = mapped_column(Float)
    lng: Mapped[float | None] = mapped_column(Float)
    image_url: Mapped[str | None] = mapped_column(Text)
    # MEH-1657: one of app/constants.py EVENT_CATEGORY_KEYS —
    # "שוק" | "קטיף" | "טעימות" | "אחר".
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    price: Mapped[int | None] = mapped_column(
        Integer, default=0
    )  # 0 = free, unless price_on_request
    # MEH-4423: «מחיר בפנייה» — the price is agreed per request. The price is
    # then 0 (CHECK below, revision 2bfca0f512a7); the page never says «חינם».
    price_on_request: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false"), default=False
    )
    max_participants: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # MEH-4800: the owner's own count of people who signed up off the site
    # (WhatsApp, phone); they share max_participants with the site's sign-ups.
    participants_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    registration_url: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )  # external signup link
    # MEH-2763: how a visitor signs up — the owner picks it per event. One of
    # REGISTRATION_METHODS, or "none" (MEH-4080); CHECK in revisions
    # e8c4a1f2b7d9, c4e7a2f9b1d6.
    registration_method: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        server_default=text("'site_form'"),
        default="site_form",
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)

    producer = relationship("Producer")

    __table_args__ = (
        CheckConstraint(
            "NOT price_on_request OR COALESCE(price, 0) = 0",
            name="events_price_on_request_check",
        ),
        CheckConstraint(
            "price >= 0 AND max_participants >= 0",
            name="ck_events_amounts",
        ),
        CheckConstraint("participants_count >= 0", name="ck_events_participants_count"),
    )

    @validates("city")
    def _canonical_city(self, _key: str, value: str | None) -> str | None:
        # MEH-2602: one spelling per city, as in Producer.city.
        return canonical_city(value)


class Experience(Base):
    """
    Community-submitted experiences (workshops, food tours, nutrition classes).

    Intentionally separate from `Event`. The axis is ONE-TIME vs SIGN-UP
    (locked 27/07, reaffirmed 28/07 — MEH-1657):
      - Event      = something that happens ONCE, on a date. An open day, a
                     market stall, a seasonal harvest, a launch. Flat `price`,
                     an external `registration_url`, and that's it.
      - Experience = a guided activity people SIGN UP for. Priced per person,
                     capped, and repeatable — which is why this model carries
                     `is_recurring`, `recurring_schedule`, `price_per_person`,
                     `duration_minutes` and `requirements`, and Event
                     carries none of them. (`participants_count`, the sign-ups
                     made off the site, is on both since MEH-4800.)

    Industry precedent for the split: Airbnb Experiences (recurring, bookable,
    per-person) vs Eventbrite (dated events, multiple dates resolved *inside*
    one event rather than as a separate entity).

    Host type is an IMPLEMENTATION DETAIL of that axis, not the definition:
    an Experience is keyed on `host_user_id` (a User) while an Event is keyed
    on `producer_id`, and an Experience additionally requires Claude
    pre-moderation AND admin approval. This docstring previously stated the
    axis WAS who hosts — that was stale, the fields had already overtaken it,
    and it actively misled readers into thinking the two models overlap.

    Moderation flow:
      status: pending | approved | rejected | changes_requested
      moderation_status: APPROVED | FLAGGED | REJECTED (from Claude)

    REJECTED from Claude blocks the create call (HTTP 400). APPROVED/FLAGGED
    both persist as status='pending' and wait for admin review — the
    distinction is surfaced to admin so FLAGGED submissions get extra
    scrutiny. Admin clears the queue via /admin/experiences approve /
    reject / request-changes.

    Privacy: `address` is stored but NOT returned in the public list
    (mirrors home_products.street/zip_code behaviour from FIXES_V2.md #7c).
    Only the owner + admin see the full address in the detail endpoint.
    """

    __tablename__ = "experiences"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )

    # Core content
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    # e.g. "בישול" | "תזונה" | "סיור אוכל" — keys mirror
    # frontend/lib/event-categories.js EXPERIENCE_CATEGORIES.
    category: Mapped[str | None] = mapped_column(String(50), nullable=True)

    # Host — an email-verified producer-role user (not necessarily an
    # approved business): submit_experience requires require_verified_producer
    # (MEH-2246: role + email_verified), and the public feed INNER-JOINs
    # Producer + is_business() (visible_experiences_query), so a
    # consumer-hosted row could never be public. MEH-2870: this used to say
    # "any logged-in user (consumer / producer / admin)".
    host_user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )

    # Schedule — matches Event.event_date/event_time convention for consistency
    event_date: Mapped[date] = mapped_column(Date, nullable=False)
    event_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_recurring: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    recurring_schedule: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )  # "כל שישי 9:00-12:00"
    # MEH-4019: «בתיאום מראש» — no fixed date. event_date is then a
    # placeholder the API sets (the day it was saved) and is_recurring is
    # true, so the feed keeps it; the page shows «מועד בתיאום מראש». Sign-ups
    # while it has no upcoming date are 'interested' (services/experience_interest.py).
    by_arrangement: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false"), default=False
    )
    # MEH-3440 (MEH-3264): the dates an owner opens for a recurring workshop —
    # [{"date": "YYYY-MM-DD", "time": "HH:MM", "participants_count": int}].
    # NULL / [] = no dates set: one pool of places, as before. Uniqueness and
    # the 12-date cap are the API's (a column, not a table — see revision
    # f2c8a4d6e9b1 for why).
    sessions: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    # MEH-3898: a course — the meetings of ONE sign-up, [{"date", "time"}],
    # soonest first. NULL = not a course. event_date / event_time are the
    # first meeting, so sign-ups close when it starts. Never together with
    # is_recurring (the API refuses it, services/course_meetings.py).
    course_meetings: Mapped[Any | None] = mapped_column(JSONB, nullable=True)

    # Location — producer_farm is explicitly NOT an option; that's what Event is for
    location_type: Mapped[str | None] = mapped_column(
        String(20), default="home"
    )  # home | public
    city: Mapped[str | None] = mapped_column(String(100))
    address: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )  # private — only owner/admin see it
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Capacity + pricing
    max_participants: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # MEH-2665: optional minimum to run it; the page reads it against the
    # host-reported participants_count («נפתחת ב-N נרשמים לפחות»).
    min_participants: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # MEH-4467: the day the business was last told was below that minimum
    # (services/registration_reminders.py), so each day is told once.
    min_notice_for: Mapped[date | None] = mapped_column(Date, nullable=True)
    participants_count: Mapped[int | None] = mapped_column(Integer, default=0)
    price_per_person: Mapped[Decimal | None] = mapped_column(
        Numeric(10, 2), nullable=True
    )  # NULL / 0 = free
    # MEH-4423: «מחיר בפנייה» — the price is agreed per request; the price is
    # then NULL (CHECK below, revision 2bfca0f512a7), never shown as «חינם».
    price_on_request: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false"), default=False
    )

    # Prep
    requirements: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-4467: what the price covers, one item per line; NULL = not said.
    included: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-4467: allergen codes in the food, as on a group buy (MEH-3610).
    # NULL = not declared; [] never persists.
    allergens: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)

    # MEH-2763: how a visitor signs up — the host picks it per experience (one
    # of REGISTRATION_METHODS). registration_url is used by "external_url" only.
    registration_method: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        server_default=text("'site_form'"),
        default="site_form",
    )
    registration_url: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # Moderation
    status: Mapped[str | None] = mapped_column(
        String(30), default="pending"
    )  # pending | approved | rejected | changes_requested
    moderation_status: Mapped[str | None] = mapped_column(
        String(20), nullable=True
    )  # APPROVED | FLAGGED | REJECTED
    moderation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    moderation_suggestion: Mapped[str | None] = mapped_column(Text, nullable=True)
    admin_feedback: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )  # populated on "request changes"
    rejection_reason: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )  # populated on "reject"

    # MEH-1419: reversible host cancel — mirrors Event.is_active (models.py:903).
    # Non-null + server_default true to match the MEH-1419 Alembic migration
    # (keeps `alembic check` drift-free; existing rows backfill to active). The
    # public list filters is_active IS TRUE; /mine returns inactive too so the
    # dashboard can show + reactivate a cancelled experience.
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true"), default=True
    )

    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)
    updated_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now
    )

    host = relationship("User", foreign_keys=[host_user_id])

    __table_args__ = (
        CheckConstraint(
            "NOT price_on_request OR COALESCE(price_per_person, 0) = 0",
            name="experiences_price_on_request_check",
        ),
        CheckConstraint(
            "price_per_person >= 0 AND duration_minutes >= 0 AND "
            "min_participants >= 0 AND max_participants >= 0 AND "
            "participants_count >= 0",
            name="ck_experiences_amounts",
        ),
    )

    @validates("city")
    def _canonical_city(self, _key: str, value: str | None) -> str | None:
        # MEH-2602: one spelling per city, as in Producer.city.
        return canonical_city(value)


# MEH-2763: the four ways an event / experience owner can take sign-ups.
# "site_form" stores a Registration row; the other three are outbound links
# the site never observes (ADR-031).
REGISTRATION_METHODS = ("site_form", "whatsapp", "phone", "external_url")
# MEH-4080: events (not experiences) may also be "none" — no sign-up, the
# visitor just comes (schemas.events.EventRegistrationMethod; CHECK in
# revision c4e7a2f9b1d6).


class Registration(UpdatedAt, Base):
    """MEH-2763 — one visitor's sign-up to an event OR an experience, taken
    through the on-site form (registration_method = "site_form").

    No account: name, phone and email are what the visitor typed. They are
    shown to the owner (dashboard list + notification email) and purged 30
    days after the item's date (services/retention_purge.py) — the promise the
    form makes under the submit button.

    Exactly one of event_id / experience_id is set (CHECK). Two real FKs
    rather than a (kind, item_id) pair, so deleting the item cascades.
    cancel_token is the only credential for the visitor's cancel link.
    """

    __tablename__ = "registrations"
    __table_args__ = (
        CheckConstraint(
            "(event_id IS NULL) <> (experience_id IS NULL)",
            name="ck_registrations_one_item",
        ),
        CheckConstraint(
            # MEH-3314: 'waitlisted' = a full item's waitlist, same form.
            # MEH-4019: 'interested' = «אני רוצה להשתתף» on a workshop
            # «בתיאום מראש» with no date yet; it holds no place.
            "status IN ('registered', 'cancelled', 'waitlisted', 'interested')",
            name="ck_registrations_status",
        ),
        # MEH-3315: a sign-up for up to 10 people; who came, for the owner.
        CheckConstraint(
            "party_size BETWEEN 1 AND 10", name="ck_registrations_party_size"
        ),
        CheckConstraint(
            "attendance IS NULL OR attendance IN ('attended', 'no_show')",
            name="ck_registrations_attendance",
        ),
        # MEH-3440: a date belongs to a workshop sign-up only, and a time
        # never stands without its date.
        CheckConstraint(
            "session_date IS NULL OR experience_id IS NOT NULL",
            name="ck_registrations_session_experience",
        ),
        CheckConstraint(
            "session_time IS NULL OR session_date IS NOT NULL",
            name="ck_registrations_session_time_needs_date",
        ),
        CheckConstraint(
            # MEH-4467: the shape and not the list (app/data/site_languages.py).
            "buyer_locale ~ '^[a-z]{2}$'",
            name="registrations_buyer_locale_check",
        ),
        Index("ix_registrations_event_id", "event_id"),
        Index("ix_registrations_experience_id", "experience_id"),
        # MEH-3440: places, waitlist and the duplicate check count per date.
        Index(
            "ix_registrations_experience_session",
            "experience_id",
            "session_date",
            "session_time",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    event_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("events.id", ondelete="CASCADE"), nullable=True
    )
    experience_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("experiences.id", ondelete="CASCADE"),
        nullable=True,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    email: Mapped[str] = mapped_column(String(200), nullable=False)
    cancel_token: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        server_default=text("'registered'"),
        default="registered",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3314: when this waitlisted visitor was emailed a freed spot (once).
    waitlist_offered_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-3312: when the last evening-before reminder went out. NULL = never.
    reminder_sent_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-4467: when she was asked for a review after it took place (once).
    review_requested_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-4019: this interested visitor was emailed that a date opened (once).
    interest_notified_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-3315: places this sign-up takes (capacity sums it), and whether the
    # party came — the owner's note only, it blocks nothing.
    # MEH-4467: what the visitor wants the business to know (an allergy, a child
    # who comes along). Only the owner's list and her email show it.
    note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    party_size: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, server_default=text("1"), default=1
    )
    attendance: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # MEH-3440: the date of a recurring workshop this sign-up is for. NULL =
    # no date (an event, a one-off, or a recurring one with no dates set).
    session_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    session_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    # MEH-4467: which site she signed up on; only her own emails read it.
    buyer_locale: Mapped[str | None] = mapped_column(String(2), nullable=True)

    event = relationship("Event")
    experience = relationship("Experience")


class GroupBuy(UpdatedAt, Base):
    """MEH-52: group purchase with commit counter and price unlock."""

    __tablename__ = "group_buys"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    price_per_unit_regular: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False
    )
    price_per_unit_group: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False
    )
    min_participants: Mapped[int] = mapped_column(Integer, nullable=False)
    max_participants: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # MEH-3592: a cap in units (kg, jars) beside the cap in people — one
    # participant may ask for many units. NULL = no cap. Alembic-only.
    max_units: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # MEH-4802: the owner's own count of people who joined off the site
    # (WhatsApp, phone) and of the units they asked for. People share
    # max_participants and min_participants with the site's joins, units share
    # max_units. DO NOT price by them: tiers, the ledger and refunds read
    # commits only.
    outside_participants: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    outside_units: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    # MEH-3592: set when the business stops new joins before the deadline
    # (Eventbrite «stop sales»); NULL = joins open. Existing participants stay.
    joins_closed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3597: the pickup window, naive UTC like `deadline`. Both or neither
    # (GroupBuyCreate). The free-text pickup_note stays beside it.
    pickup_starts_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    pickup_ends_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3610: the allergens the business declares, as a rescue bag does
    # (MEH-2752). NULL = not declared; [] never persists. Alembic-only.
    allergens: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)
    # MEH-3610: the branch people pick up from. SET NULL: a deleted branch
    # leaves the free-text pickup note, never a dead reference.
    pickup_location_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_locations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # MEH-3610: one-way stamp of the «האיסוף מחר» email (one per group).
    pickup_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    deadline: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    city: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # MEH-1457: free-text "מתי ואיך מקבלים" (OFN "Ready for" precedent).
    # Nullable — hidden on the public page when NULL. Alembic-only (MEH-267).
    fulfillment_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-2621: the same answer split in two — where/when to pick up, and
    # where/for how much it is delivered. New rows carry one or both; rows
    # from before carry only fulfillment_note. Alembic-only (MEH-267).
    pickup_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    delivery_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # open | funded | cancelled | fulfilled
    status: Mapped[str] = mapped_column(String(20), default="open", nullable=False)
    # MEH-1651: one-way latch for the open->funded notification pair. NULL =
    # never sent. `status` cannot carry this on its own because it legitimately
    # flaps: cancelling below min_participants reverts it to "open" and the next
    # join re-crosses the threshold, so a status-keyed send would re-spam every
    # participant on every flap.
    # DO NOT clear this on the funded->open revert path — that re-arms the
    #        notification, which is the exact failure the column prevents.
    funded_notified_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-3311: stamps for the funded→open→funded flap, so a flapping group
    # mails each participant at most three times in all (funded, below goal,
    # back at goal). `below` is set once; `refunded` moves forward when it
    # tells whoever joined since (MEH-4467).
    below_goal_notified_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    refunded_notified_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # slk item 2 (revision 46f93af4b4ae): up to 3 lower prices by committed
    # units, [{"min_units", "price"}], validated by the stage-B writer.
    # NULL = no tiers. Read only through services/group_buy_pricing.py.
    # none_as_null: a Python None is SQL NULL, not the JSON value null, which
    # the CHECK below refuses (jsonb_typeof = 'null').
    price_tiers: Mapped[Any | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )
    # The price per unit frozen once at the deadline; NULL until then (and for
    # every group without tiers). Never recomputed after it is set.
    final_price_per_unit: Mapped[Decimal | None] = mapped_column(
        Numeric(10, 2), nullable=True
    )
    # slk item 2b (MEH-4439, revision b3d5f7a9c1e4): a participant whose own
    # order is at least bulk_min_units pays the lower of the group price and
    # bulk_price_per_unit. Both NULL = none. Read only through
    # services/group_buy_pricing.py (participant_unit_price).
    bulk_min_units: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bulk_price_per_unit: Mapped[Decimal | None] = mapped_column(
        Numeric(10, 2), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )

    # Mirrors of the CHECKs in revision 46f93af4b4ae, so create_all (tests)
    # and DB_SCHEMA.md carry them too.
    __table_args__ = (
        CheckConstraint(
            "price_tiers IS NULL OR jsonb_typeof(price_tiers) = 'array'",
            name="group_buys_price_tiers_check",
        ),
        CheckConstraint(
            "final_price_per_unit IS NULL OR final_price_per_unit > 0",
            name="group_buys_final_price_check",
        ),
        # Mirror of revision b3d5f7a9c1e4.
        CheckConstraint(
            "(bulk_min_units IS NULL AND bulk_price_per_unit IS NULL) OR "
            "(bulk_min_units IS NOT NULL AND bulk_price_per_unit IS NOT NULL "
            "AND bulk_min_units >= 2 AND bulk_price_per_unit > 0 "
            "AND bulk_price_per_unit < price_per_unit_group)",
            name="group_buys_bulk_price_check",
        ),
        CheckConstraint(
            "price_per_unit_regular >= 0 AND price_per_unit_group >= 0 AND "
            "min_participants >= 0 AND max_participants >= 0 AND max_units >= 0",
            name="ck_group_buys_amounts",
        ),
        CheckConstraint(
            "outside_participants >= 0 AND outside_units >= 0",
            name="ck_group_buys_outside",
        ),
    )

    @validates("city")
    def _canonical_city(self, _key: str, value: str | None) -> str | None:
        # MEH-2602: one spelling per city, as in Producer.city.
        return canonical_city(value)

    # MEH-2503: passive_deletes defers to the DB ON DELETE CASCADE. Without it
    # db.delete(producer) tried to NULL the NOT NULL producer_id → 500 on
    # every delete of a business that ever had a group buy (MEH-816 class).
    producer = relationship(
        "Producer", backref=backref("group_buys", passive_deletes=True)
    )
    commits = relationship(
        "GroupBuyCommit", back_populates="group_buy", cascade="all, delete-orphan"
    )
    pickup_location = relationship("ProducerLocation")  # MEH-3610
    # MEH-3592: the DB cascades (passive_deletes), like producer above.
    waitlist = relationship(
        "GroupBuyWaitlist", back_populates="group_buy", passive_deletes=True
    )


class GroupBuyCommit(UpdatedAt, Base):
    """MEH-52: a user's commitment to join a group buy."""

    __tablename__ = "group_buy_commits"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    group_buy_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("group_buys.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    # MEH-3735: four digits she shows at pickup, as a rescue bag's code. The
    # business sees codes, never names (MEH-1651). Nullable only for the
    # expand step; the revision gives every existing row one.
    pickup_code: Mapped[str | None] = mapped_column(String(4), nullable=True)
    # MEH-3735: at most one of these is set, by the business after pickup
    # (services/group_buy_no_show.py). Both NULL = not marked yet.
    handed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    no_show_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-3897: how this join is paid, as the business set it at join time
    # (models/rescue.RESERVATION_TIMINGS). NULL = before the column.
    prepay_timing: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # MEH-4467: what she wants the business to know, shown beside her pickup
    # code. Cleared 30 days after the group ended (services/retention_messages).
    note: Mapped[str | None] = mapped_column(String(300), nullable=True)

    __table_args__ = (
        UniqueConstraint("group_buy_id", "user_id", name="uq_group_buy_user"),
        UniqueConstraint(
            "group_buy_id", "pickup_code", name="uq_group_buy_commits_code"
        ),
        CheckConstraint(
            "pickup_code IS NULL OR pickup_code ~ '^[0-9]{4}$'",
            name="group_buy_commits_pickup_code_check",
        ),
        CheckConstraint(
            "handed_at IS NULL OR no_show_at IS NULL",
            name="group_buy_commits_one_outcome_check",
        ),
        CheckConstraint(
            "prepay_timing IS NULL OR prepay_timing IN ('advance', 'deposit', 'counter')",
            name="group_buy_commits_prepay_timing_check",
        ),
        CheckConstraint(
            "quantity >= 1",
            name="ck_group_buy_commits_amounts",
        ),
    )

    group_buy = relationship("GroupBuy", back_populates="commits")
    # MEH-2503: same as GroupBuy.producer — a user who ever joined a group buy
    # could not delete her account (NotNullViolation on user_id).
    user = relationship(
        "User", backref=backref("group_buy_commits", passive_deletes=True)
    )


class GroupBuyWaitlist(UpdatedAt, Base):
    """MEH-3592: a signed-in visitor waiting for a place in a full group buy.

    When a place frees (a leave, a smaller quantity, a raised cap), the first
    row not yet offered gets one email; the place is not held — whoever joins
    first gets it (the events waitlist, MEH-3314, works the same way). Joining
    deletes her row. Capped at WAITLIST_MAX rows per group buy (MEH-3022).
    """

    __tablename__ = "group_buy_waitlist"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    group_buy_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("group_buys.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    offered_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("group_buy_id", "user_id", name="uq_group_buy_waitlist_user"),
        CheckConstraint(
            "quantity >= 1",
            name="ck_group_buy_waitlist_amounts",
        ),
    )

    # Same as GroupBuyCommit: the DB cascades, so deleting a user or a group
    # buy never tries to NULL these NOT NULL keys (MEH-2503 class).
    group_buy = relationship("GroupBuy", back_populates="waitlist")
    user = relationship(
        "User", backref=backref("group_buy_waitlist", passive_deletes=True)
    )
