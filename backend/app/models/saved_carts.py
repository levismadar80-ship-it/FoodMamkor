"""
Module:   saved_carts
Purpose:  A signed-in buyer's open cart per business, kept on the server, and
          her consent to one reminder email about a cart she did not send
          (Sapir 14/12/2026, «מאשרת לעשות הכל בנוסף»).
Touches:  DB tables saved_carts, cart_reminder_consents. No other side effects.
Does NOT: decide when a reminder goes or write the email
          (services/cart_reminder.py). The browser's copy
          (frontend/lib/order-cart-saved.js) stays what the page reads; this
          is its mirror, written on every change she makes while signed in.
Related:  alembic revision e2c9a7f4b1d6, routers/saved_carts.py
History:  Refs MEH-4069 (creation, 14/12/2026)
"""

import uuid

from sqlalchemy import Column, DateTime, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.utils.clock import utc_now

# The wording of the opt-in she agreed to, by where she agreed (s. 30A:
# consent is proven by what she saw). Change a value with its copy, never in
# place of it.
CART_REMINDER_CONSENT_VERSIONS = {
    "order_sheet": "2026-12-order-sheet-v2",
    "settings": "2026-12-settings-v1",
}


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

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    producer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    picks = Column(JSONB, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    # Her last change. The reminder waits for this to be old enough.
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)
    # When the one reminder for this cart was claimed. NULL = not reminded.
    # DO NOT clear it on a later change: one email per cart, not per edit.
    reminded_at = Column(DateTime, nullable=True)


class CartReminderConsent(Base):
    """A row = she agreed to a reminder email about a cart she left.
    «הסרה» sets `withdrawn_at` and keeps the row, so the consent behind
    every email already sent can still be shown; agreeing again clears it
    and stamps the new time and wording. No row, or withdrawn = no email."""

    __tablename__ = "cart_reminder_consents"

    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    consent_version = Column(String(40), nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)
    # The account's last reminder, whichever cart it was about: the weekly
    # cap. DO NOT read it from saved_carts — an order deletes that row.
    last_reminded_at = Column(DateTime, nullable=True)
    # When she turned it off. NULL = on.
    withdrawn_at = Column(DateTime, nullable=True)
