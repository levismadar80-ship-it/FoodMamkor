"""
Module:   saved_carts
Purpose:  A signed-in buyer's open cart per business, kept on the server, and
          her consent to one reminder email about a cart she did not send
          (Sapir 14/12/2026, «מאשרת לעשות הכל בנוסף»).
Touches:  DB tables saved_carts, cart_reminder_consents,
          cart_reminder_past_consents. No other side effects.
Does NOT: decide when a reminder goes or write the email
          (services/cart_reminder.py). The browser's copy
          (frontend/lib/order-cart-saved.js) stays what the page reads; this
          is its mirror, written on every change she makes while signed in.
Related:  alembic revisions e2c9a7f4b1d6, d7a3e9c1f5b8, routers/saved_carts.py
History:  Refs MEH-4069 (creation, 14/12/2026)
"""

import uuid

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.models.utc_datetime import UtcDateTime
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
from typing import Any

# The wording of the opt-in she agreed to, by where she agreed (s. 30A:
# consent is proven by what she saw). A changed wording gets a new value:
# tests/test_cart_reminder_consent_wording.py fails when it does not.
# Only these and CART_REMINDER_STILL_HOLD count as consent
# (services/cart_reminder.py): the ones before said «מייל» and not «פרסומת»,
# so an account that holds one is asked again.
CART_REMINDER_CONSENT_VERSIONS = {
    "order_sheet": "2026-12-order-sheet-v4",
    "settings": "2026-12-settings-v3",
}
# The words before the 27/12/2026 shortening asked for the same thing: an
# advertising email, one a week, for every business. Such a consent still
# holds, so nobody is asked again.
CART_REMINDER_STILL_HOLD = ("2026-12-order-sheet-v3", "2026-12-settings-v2")


class SavedCart(Base):
    """One buyer's picks at one business: line key → quantity, the same
    shape as the browser's `meh_cart_<producerId>`. Both FKs cascade: a
    deleted account or business takes its carts with it."""

    __tablename__ = "saved_carts"
    __table_args__ = (
        UniqueConstraint("user_id", "producer_id", name="uq_saved_carts_user_producer"),
        Index("ix_saved_carts_producer_id", "producer_id"),
        # The hourly run reads carts by age.
        Index("ix_saved_carts_updated_at", "updated_at"),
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
    )
    picks: Mapped[Any] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, nullable=False
    )
    # Her last change. The reminder waits for this to be old enough.
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
    # When the one reminder for this cart was claimed. NULL = not reminded.
    # DO NOT clear it on a later change: one email per cart, not per edit.
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CartReminderConsent(Base):
    """A row = she agreed to a reminder email about a cart she left.
    «הסרה» sets `withdrawn_at` and keeps the row. Agreeing again stamps the
    new time and wording; if a reminder went out under the old consent, that
    one is copied to CartReminderPastConsent first. No row, withdrawn, or a
    wording that is neither current nor in CART_REMINDER_STILL_HOLD = no email."""

    __tablename__ = "cart_reminder_consents"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    consent_version: Mapped[str] = mapped_column(String(40), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
    # The account's last reminder, whichever cart it was about: the weekly
    # cap. DO NOT read it from saved_carts — an order deletes that row.
    last_reminded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # When she turned it off. NULL = on.
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CartReminderPastConsent(Base):
    """A consent that stood behind a reminder already sent, kept when a newer
    one took its place (MEH-4467). Written only then, so rows grow with the
    reminders an account got, not with how often it turns the switch. Never read by the site: it is proof."""

    __tablename__ = "cart_reminder_past_consents"
    __table_args__ = (Index("ix_cart_reminder_past_consents_user_id", "user_id"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    consent_version: Mapped[str] = mapped_column(String(40), nullable=False)
    given_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    # When she turned it off, or when the newer consent replaced it.
    ended_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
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
