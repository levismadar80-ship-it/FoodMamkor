"""
Module:   holiday_campaigns
Purpose:  One email campaign before a holiday (MEH-4210): its subject, body,
          link and send time, and where it is on the way to sent. The calendar
          writes it already approved (services/holiday_campaign_auto.py).
Touches:  DB table holiday_campaigns. No other side effects.
Does NOT: send anything (services/holiday_campaigns.py) or pick recipients:
          only newsletter_subscribers rows whose consent_version said
          «פרסומת» get one (services/advertising_mail.py).
Related:  app/routers/admin_holiday_campaigns.py, alembic revision
          f2a6c8e0b4d7, docs/STATE_MACHINES.md «holiday_campaigns.status»
History:  MEH-4210 (creation, 04/12/2026)
"""

import uuid

from sqlalchemy import (
    CheckConstraint,
    Column,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now

# draft → approved → sending → sent; draft or approved → cancelled, and an
# admin may take a cancel back (cancelled → approved).
HOLIDAY_CAMPAIGN_STATUSES = ("draft", "approved", "sending", "sent", "cancelled")


class HolidayCampaign(UpdatedAt, Base):
    """`send_at` is naive UTC. `subject` is stored without the «פרסומת:»
    prefix; the sender adds it, so no campaign can go out without it."""

    __tablename__ = "holiday_campaigns"
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'approved', 'sending', 'sent', 'cancelled')",
            name="ck_holiday_campaigns_status",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    holiday_key = Column(String(30), nullable=False)
    subject = Column(String(120), nullable=False)
    body = Column(Text, nullable=False)
    cta_path = Column(String(200), nullable=False)
    send_at = Column(UtcDateTime, nullable=False)
    status = Column(String(12), nullable=False, default="draft", server_default="draft")
    approved_at = Column(UtcDateTime, nullable=True)
    approved_by = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    sent_at = Column(UtcDateTime, nullable=True)
    recipients_count = Column(Integer, nullable=True)
    created_at = Column(UtcDateTime, nullable=False, default=utc_now)
