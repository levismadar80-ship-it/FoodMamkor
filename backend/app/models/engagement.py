"""
Module:    models/engagement
Purpose:   What visitors do with a business page: favourites, saved
           items, alerts, delivery waitlist, reviews, newsletter, contact
           messages, reports, search queries.
Does NOT:  Hold view or click counters (analytics.py).
Split out of models/models.py (MEH-3269); the code is moved verbatim and
every name is still importable from app.models.models.
"""

import uuid
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSON, UUID
from sqlalchemy.orm import relationship
from app.models.utc_datetime import CreatedAt, UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
from typing import Any


class Favorite(UpdatedAt, Base):
    __tablename__ = "favorites"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,  # MEH-4443 step C: FK index
    )
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)

    user = relationship("User", back_populates="favorites")
    producer = relationship("Producer", back_populates="favorited_by")


# MEH-2556: the content types a user can save next to a business. One list,
# mirrored by the DB CHECK in Alembic revision 9c534d477f2b — a new type means
# a new revision AND an entry here, never one without the other.
SAVED_ITEM_TYPES = ("recipe", "event", "experience")


class SavedItem(UpdatedAt, Base):
    """MEH-2556 — a recipe, event or experience a user saved to «המועדפים שלי».

    Businesses keep their own `favorites` table: `FavoriteAlert` (the
    «קבלת עדכונים» preferences) hangs off a saved business, and nothing hangs
    off a saved recipe or event. Two tables, two jobs — this one is not a
    second owner of business favorites (MEH-271 smell #1).

    `item_id` has no foreign key on purpose: it points at a different table per
    `item_type`. The read path (MEH-2557) joins each type against its own table
    and serves only rows that are still public, so a deleted or hidden item
    drops out of the list instead of 500'ing — the same contract
    `GET /users/me/favorites` keeps for businesses (MEH-248, MEH-2513).

    `user_id` cascades: deleting an account deletes its saves. No separate
    index on it: the UNIQUE (user_id, item_type, item_id) btree leads with
    user_id and already serves every per-user query.
    """

    __tablename__ = "saved_items"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "item_type", "item_id", name="uq_saved_items_user_item"
        ),
        # Built from SAVED_ITEM_TYPES so the model holds one copy of the list,
        # not two; the revision's literal CHECK is pinned by a test.
        CheckConstraint(
            "item_type IN ({})".format(", ".join(f"'{t}'" for t in SAVED_ITEM_TYPES)),
            name="saved_items_item_type_check",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    item_type: Mapped[str] = mapped_column(String(20), nullable=False)
    item_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )


class FavoriteAlert(Base):
    """MEH-54: per-producer alert preferences for favorited producers.

    One row per (user, producer) pair — UNIQUE enforced at DB level.
    Each bool controls whether that alert type fires for this user+producer.
    push_subscription stores the Web Push API subscription JSON
    ({endpoint, keys: {p256dh, auth}}); nullable when push not granted.
    """

    __tablename__ = "favorite_alerts"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "producer_id", name="uq_favorite_alert_per_producer"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    notify_new_product: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    notify_new_event: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    notify_delivery_area: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    # MEH-1361: 4th alert type — fires when a favorited producer's recipe
    # first becomes publicly visible (admin approve). server_default in the
    # migration opts existing rows in, matching the sibling columns' default.
    notify_new_recipe: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    # MEH-2828: 5th alert type — fires when a favorited producer opens a group
    # buy. Nullable + server_default true, exactly like MEH-1361; unlike the
    # siblings, the code reads NULL as ON (alerts.py, Sapir 08/11).
    notify_new_group_buy: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    # MEH-3117: 6th alert type — fires when a favorited producer publishes
    # rescue bags for TODAY. Same shape as notify_new_group_buy (NULL = ON).
    notify_new_rescue: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    # MEH-4569: 7th alert type — fires when a favorited business posts an
    # update on its page. NOT NULL with server_default true (the MEH-4460
    # table rules forbid a new nullable Boolean), so there is no NULL to read.
    notify_new_post: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    push_subscription: Mapped[Any | None] = mapped_column(JSON, nullable=True)
    whatsapp_opt_in: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)
    updated_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now
    )

    user = relationship("User")
    producer = relationship("Producer")


class DeliveryWaitlistEntry(UpdatedAt, Base):
    """MEH-2618: «תודיעו לי כשתגיעו ל{עיר}» — one row per (business, city, email).

    The Oddbox / Hungry Harvest pattern: a visitor whose city the business does
    not deliver to leaves an email and the city, with NO account, and is mailed
    once when the business adds that city to its delivery areas
    (services/delivery_waitlist.notify_cities, fired from PUT /producers/me).

    `city` keeps the visitor's own spelling for the email she receives;
    `city_key` is `app.data.cities.city_key(city)` — the same comparison form
    `GET /cities` and the favorite-alert geo filter use — so "תל אביב - יפו"
    typed by the business matches "תל אביב-יפו" typed by her. The UNIQUE is on
    the key, not the display spelling, so one person cannot occupy two rows
    with two spellings.

    `user_id` is set when she was signed in (ON DELETE SET NULL: deleting the
    account keeps the email's own consent intact; the unsubscribe link in
    every email removes the row). `notified_at` is the once-only guard.
    """

    __tablename__ = "delivery_waitlist"
    __table_args__ = (
        UniqueConstraint(
            "producer_id", "city_key", "email", name="uq_delivery_waitlist_city_email"
        ),
        CheckConstraint(
            # MEH-4467: the shape and not the list (app/data/site_languages.py).
            "buyer_locale ~ '^[a-z]{2}$'",
            name="delivery_waitlist_buyer_locale_check",
        ),
        Index("ix_delivery_waitlist_producer_city", "producer_id", "city_key"),
        # MEH-2673: the per-address resend cooldown looks up by email.
        Index("ix_delivery_waitlist_email_host_sent", "email", "host_confirm_sent_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    city: Mapped[str] = mapped_column(String(60), nullable=False)
    city_key: Mapped[str] = mapped_column(String(60), nullable=False)
    email: Mapped[str] = mapped_column(String(200), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    notified_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-2673: «אשמח לארח נקודת מסירה ב{עיר}». True = she ticked the box AND
    # clicked the confirmation link mailed to this address — consent for THIS
    # business to see her email; the owner reads it on /producers/me/analytics
    # → pickup_hosts. Set only by POST /delivery-waitlist/host-confirm; a later
    # plain signup does not flip it back (the unsubscribe link removes the row).
    wants_to_host: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    # MEH-2673: when the last host-confirmation mail went out — the per-entry
    # resend cooldown (services/delivery_waitlist.claim_host_confirm_send).
    host_confirm_sent_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-2673: when the link was clicked — the consent record behind
    # wants_to_host (Privacy Law amendment 13: who consented to what, when).
    host_confirmed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-4467: which site she asked on; only her own emails read it.
    buyer_locale: Mapped[str | None] = mapped_column(String(2), nullable=True)

    producer = relationship("Producer")


class AlertLog(CreatedAt, UpdatedAt, Base):
    """MEH-1338: append-only ledger of delivered favorite-alerts, per channel —
    the frequency-cap backing store for `fire_alerts`.

    The cap is "at most one message per (user, producer) in a rolling 24h
    window", whatever the channel (MEH-4467; it was one per channel), so the
    cap check is an EXISTS on (user_id, producer_id, sent_at >= now-24h) — the
    composite index below serves it by its first two columns. `alert_type` is recorded but is NOT part
    of the cap key (a new_product and a new_event from the same producer
    within 24h still collapse to one send). It IS read for one
    longer, per-type window: new_rescue and new_post, at most once a week per
    (user, producer) (`_TYPE_CAP_WINDOWS` in routers/alerts.py). It is
    also read for the owner's «how many got it» (services/producer_posts.py).

    Append-only from the request path; rows older than 30 days are deleted by
    the daily retention purge (services/retention_purge.py, MEH-2303). Rows
    CASCADE-delete with their user/producer.
    """

    __tablename__ = "alert_log"
    __table_args__ = (
        Index(
            "ix_alert_log_cap_lookup",
            "user_id",
            "producer_id",
            "channel",
            "sent_at",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    channel: Mapped[str] = mapped_column(
        String(16), nullable=False
    )  # "push" | "whatsapp"
    alert_type: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # new_event|new_product|delivery_area
    sent_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    # MEH-4467: the update (producer_posts.id) this alert told about; NULL for
    # every other type and for rows from before the column. No foreign key on
    # purpose: a post deleted while its alerts are going out must not fail the
    # insert, or a message that went out would be missing from the cap.
    post_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)


# MEH-4182: the kinds of item a report can name (kind, column, table). Must
# match TARGETS in alembic revision e5b7c3d9a1f4. `alembic check` does NOT
# compare CHECK constraints or partial-index predicates (measured 02/12,
# alembic 1.20); tests/test_meh4182_report_targets.py compares them.
REPORT_TARGETS = (
    ("recipe", "recipe_id", "producer_recipes"),
    ("experience", "experience_id", "experiences"),
    ("event", "event_id", "events"),
    ("group_buy", "group_buy_id", "group_buys"),
)
# What a visitor chose when she reported a business (MEH-1266, 27/12). Must match
# ck_report_category in revision c7e2a9f4d1b8.
REPORT_CATEGORIES = ("food_safety", "misleading", "order", "other")
REPORT_KINDS = ("business",) + tuple(k for k, _, _ in REPORT_TARGETS)


class Report(UpdatedAt, Base):
    __tablename__ = "reports"
    # MEH-773: one report per (reporter, producer) closes the check-then-act
    # race. MEH-4182 (revision e5b7c3d9a1f4): a report names what it is about
    # (target_kind), so the one-per-reporter rule is kept per kind of report,
    # by partial unique indexes.
    __table_args__ = (
        CheckConstraint(
            "target_kind IN (" + ", ".join(f"'{k}'" for k in REPORT_KINDS) + ")",
            name="ck_report_target_kind",
        ),
        CheckConstraint(
            " AND ".join(
                f"({c} IS NULL OR target_kind = '{k}')" for k, c, _ in REPORT_TARGETS
            ),
            name="ck_report_target_column",
        ),
        # MEH-4443: the largest length the API accepts (revision 87f92b7a76b5).
        CheckConstraint("char_length(reason) <= 500", name="ck_reports_reason_len"),
        CheckConstraint(
            "category IN (" + ", ".join(f"'{c}'" for c in REPORT_CATEGORIES) + ")",
            name="ck_report_category",
        ),
        Index(
            "uq_report_business",
            "reporter_id",
            "producer_id",
            unique=True,
            postgresql_where=text("target_kind = 'business'"),
        ),
        *(
            Index(
                f"uq_report_{k}",
                c,
                "reporter_id",
                unique=True,
                postgresql_where=text(f"{c} IS NOT NULL"),
            )
            for k, c, _ in REPORT_TARGETS
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # NULL = a visitor with no account (business reports only). Such a report
    # never counts toward the 3+ flag or the public report_count.
    reporter_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    # MEH-4182: what the report is about. 'business' = the whole business;
    # any other kind names one item in its column below. SET NULL (not
    # CASCADE): an owner who deletes the item must not delete the reports on
    # it, so the row stays with its kind and target_title. So an item kind
    # with a NULL column is the orphan shape, and the DB accepts it: the
    # report routes are the only writers and always set the column.
    target_kind: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="business",
        server_default=text("'business'"),
    )
    # Title of the item when reported (Text: recipe titles are Text), so the
    # admin still sees what was reported after the item is deleted.
    target_title: Mapped[str | None] = mapped_column(Text, nullable=True)
    recipe_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_recipes.id", ondelete="SET NULL"),
        nullable=True,
    )
    experience_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("experiences.id", ondelete="SET NULL"),
        nullable=True,
    )
    event_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("events.id", ondelete="SET NULL"),
        nullable=True,
    )
    group_buy_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("group_buys.id", ondelete="SET NULL"),
        nullable=True,
    )
    reason: Mapped[str | None] = mapped_column(Text)
    # NULL = an item report, or a report from before the dialog asked.
    category: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)
    # MEH-1266: report lifecycle. status ∈ {open, resolved, dismissed};
    # dashboard counters + /admin/reports filter on status == "open".
    status: Mapped[str] = mapped_column(
        String,
        nullable=False,
        default="open",
        server_default=text("'open'"),
    )
    resolved_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # SET NULL (not CASCADE): closing an account must not delete the report
    # history — only drop the resolver attribution.
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )

    reporter = relationship("User", foreign_keys=[reporter_id])
    resolver = relationship("User", foreign_keys=[resolved_by])
    producer = relationship("Producer", back_populates="reports")


class NewsletterSubscriber(UpdatedAt, Base):
    __tablename__ = "newsletter_subscribers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)
    # MEH-4210: proof of consent for holiday campaigns (s. 30A). Written by
    # POST /newsletter/confirm; NULL = not proven (rows from before it), and
    # such a row gets no campaign. consent_version names the wording she saw
    # (NEWSLETTER_CONSENT_VERSION in app/routers/marketing.py).
    consented_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    consent_version: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # MEH-4467: what she agreed to before she agreed to advertising. Proof for
    # a campaign that went out under it. DO NOT read it to pick recipients.
    earlier_consented_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    earlier_consent_version: Mapped[str | None] = mapped_column(
        String(40), nullable=True
    )


class NewsletterPastConsent(Base):
    """What someone who left the mailing list had agreed to (MEH-4467).

    Written by services/newsletter_consents.py when the subscriber row is
    deleted; one row per consent that is proven. Kept 7 years
    (retention_purge.py).
    DO NOT read it to pick recipients: everyone here asked to stop."""

    __tablename__ = "newsletter_past_consents"
    __table_args__ = (
        Index("ix_newsletter_past_consents_email", "email"),
        Index("ix_newsletter_past_consents_ended_at", "ended_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(200), nullable=False)
    consent_version: Mapped[str] = mapped_column(String(40), nullable=False)
    given_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    # When she left, or when a newer wording took this one's place.
    ended_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
    )


# The forms whose text reaches us by mail and is answered by hand (MEH-4467).
CONTACT_SOURCES = ("contact", "wrong_info", "review_report", "new_link")


class ContactMessage(UpdatedAt, Base):
    """What a person wrote to the site's team through a form. The mail about it
    is the notice; this row is what the admin marks as answered on
    /admin/requests (services/request_inbox.py)."""

    __tablename__ = "contact_messages"
    # MEH-4443: 5000 typed + the stored «נושא: …» prefix (revision 87f92b7a76b5).
    __table_args__ = (
        CheckConstraint(
            "char_length(message) <= 5100", name="ck_contact_messages_message_len"
        ),
        CheckConstraint(
            "source IN ({})".format(", ".join(f"'{s}'" for s in CONTACT_SOURCES)),
            name="ck_contact_messages_source",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)
    # NULL = from before the screen, so it is not listed there.
    source: Mapped[str | None] = mapped_column(String(20), nullable=True)
    producer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    answered_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class ProducerReview(UpdatedAt, Base):
    """Public reviews for producers (not for home-products — those have
    HomeProductRating). One review per user per producer (unique constraint).
    Aggregates maintained on producers.avg_rating + reviews_count.
    """

    __tablename__ = "producer_reviews"
    __table_args__ = (
        UniqueConstraint(
            "producer_id", "user_id", name="uq_one_review_per_producer_per_user"
        ),
        # MEH-1428: DB-level twin of the Pydantic Literal on `source` — added
        # by revision 3f9a7c2e5d18 alongside the column. MEH-4242 added
        # 'order' (revision e4b7d2a9c1f3), MEH-4467 'signup' (d6e1a4c8b3f7).
        CheckConstraint(
            "source IN ('click', 'invite_link', 'order', 'signup')",
            name="ck_producer_reviews_source",
        ),
        # MEH-2349: REJECTED is never stored (it is a 422), so only these two.
        # A CHECK passes on NULL, so no "IS NULL OR" is needed.
        CheckConstraint(
            "ai_moderation_status IN ('APPROVED', 'FLAGGED')",
            name="ck_producer_reviews_ai_moderation_status",
        ),
        # MEH-3259: same two values for the owner reply's verdict.
        CheckConstraint(
            "reply_ai_moderation_status IN ('APPROVED', 'FLAGGED')",
            name="ck_producer_reviews_reply_ai_moderation_status",
        ),
        # MEH-4443: the largest length the API accepts (revision 87f92b7a76b5).
        CheckConstraint(
            "char_length(body) <= 500", name="ck_producer_reviews_body_len"
        ),
        CheckConstraint(
            "char_length(reply) <= 1000", name="ck_producer_reviews_reply_len"
        ),
        CheckConstraint(
            "stars BETWEEN 1 AND 5",
            name="ck_producer_reviews_amounts",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    stars: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-5
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_hidden: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)
    # MEH-1039: business-owner reply to a customer review — one per review,
    # set/edited only by the producer owner (review.producer_id ==
    # user.producer_id). Both nullable / Expand-only (ADR-007) — existing rows
    # predate the reply. Naive DateTime to match created_at above and the
    # utcnow() the endpoint writes (CHUNK B). Alembic revision b8f3d21a9c47.
    reply: Mapped[str | None] = mapped_column(Text, nullable=True)
    reply_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-1428 chunk 1: how the reviewer passed the contact gate —
    # "click" (a WhatsApp/contact click row, the pre-MEH-1428 path) or
    # "invite_link" (a signed "request a review" token, reviews.py guard 3)
    # or, MEH-4242, "order" (an order this business handed over: a product
    # order or a rescue bag), or "signup" (a sign-up to its event or workshop
    # that took place).
    # NOT NULL with a server_default so every pre-existing row reads "click"
    # without a backfill — Expand-only (ADR-007). Alembic revision
    # 3f9a7c2e5d18 (down_revision f5b8d2c7a3e9 — re-pointed 05/09 when the
    # branch was synced onto staging; the revision docstring records it).
    source: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="click"
    )
    # MEH-2349: the AI verdict on the body at the last write — "APPROVED" |
    # "FLAGGED". NULL = no verdict: no body, every row that predates the
    # column, and (MEH-2390) a fail-open, so its next save re-checks; the
    # fail-open signal is the MEH-2352 Sentry report. Informational: a
    # FLAGGED review still publishes.
    # Nullable, Expand-only (ADR-007). Alembic revision c4e81a2f9b6d.
    ai_moderation_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # MEH-3259: the AI verdict on `reply` at its last write — same values and
    # NULL rules as ai_moderation_status (NULL = no reply, a fail-open, or a
    # reply that predates the column). REJECTED is a 422, never stored.
    # Nullable, Expand-only (ADR-007). Alembic revision f2c7a9d4b1e6.
    reply_ai_moderation_status: Mapped[str | None] = mapped_column(
        String(16), nullable=True
    )
    # MEH-2381: when the author last changed body or stars while the review
    # was hidden. NULL = not edited since the admin last hid or unhid it (both
    # clear it). Admin-only signal. Nullable, Expand-only (ADR-007). Alembic
    # revision d7a3f5c1e2b8.
    edited_after_hidden_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )

    producer = relationship("Producer", back_populates="reviews")
    user = relationship("User")
    # MEH-3034: up to 3 photos per review (schemas/reviews.py
    # MAX_REVIEW_PHOTOS), in the order the author picked them.
    photos = relationship(
        "ReviewPhoto",
        order_by="ReviewPhoto.position",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ReviewPhoto(Base):
    """MEH-3034: one photo on a customer review.

    The URL is always an upload of the review's author through
    POST /upload/review-photo (metadata stripped, AI-checked before it is
    stored): routers/reviews.py refuses any other URL. `is_hidden` is the
    admin's per-photo hide; the review itself stays up. Deleted with the
    review (FK CASCADE). Alembic revision 7b2e4c9a1d58.
    """

    __tablename__ = "review_photos"
    __table_args__ = (
        UniqueConstraint("review_id", "position", name="uq_review_photos_position"),
        CheckConstraint("position >= 0", name="ck_review_photos_position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    review_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_reviews.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    is_hidden: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now, server_default=func.now()
    )
    # An admin hide/unhide and an author's re-order write the row (MEH-4460).
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
    )


class SearchQuery(CreatedAt, UpdatedAt, Base):
    """Search telemetry — one row per /producers?search=... query.

    Written from producer_listing._log_search (after a /producers?q= search).
    MEH-3257 removed the public /search/trending; since MEH-4098 the admin
    analytics page reads the zero-result rows (admin_dashboard.search_misses).
    """

    __tablename__ = "search_queries"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    query: Mapped[str] = mapped_column(Text, nullable=False)
    results_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # MEH-4872: the town the search was filtered by; NULL = none was chosen.
    city: Mapped[str | None] = mapped_column(String(80), nullable=True)
    searched_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )
