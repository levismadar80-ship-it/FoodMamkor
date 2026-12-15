"""
Module:   holiday_hours (model)
Purpose:  One row per business for the pre-holiday hours reminder (MEH-4568):
          which holiday season it was last asked about, and whether the owner
          turned the reminder off.
Touches:  DB table holiday_hours_reminders. No other side effects.
Does NOT: hold the answer. «פתוחים כרגיל» / «סגורים בחג» are written to
          producers.special_hours (services/holiday_hours.py apply_choice).
Related:  app/services/holiday_hours.py, app/routers/holiday_hours.py,
          alembic revision d6b2f8a4c1e7.
History:  MEH-4568 (creation, 11/12/2026)
"""

from sqlalchemy import Column, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UtcDateTime
from app.database import Base
from app.utils.clock import utc_now


class HolidayHoursReminder(Base):
    """The primary key is the business, so a business has at most one row:
    the per-business cap of MEH-3022 is the key itself. `season` is
    «<hebrew year>-<tishrei|pesach|shavuot>»; times are naive UTC."""

    __tablename__ = "holiday_hours_reminders"

    producer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        primary_key=True,
    )
    season = Column(String(20), nullable=True)
    sent_at = Column(UtcDateTime, nullable=True)
    opted_out_at = Column(UtcDateTime, nullable=True)
    created_at = Column(UtcDateTime, default=utc_now, nullable=False)
    updated_at = Column(UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False)
