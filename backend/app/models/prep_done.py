# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   prep_done
Purpose:  One row per line of «מה להכין» that the business marked «הוכן», with
          how many were ready, so the mark shows on every phone and computer.
Touches:  DB table prep_done_marks. No other side effects.
Does NOT: hold a customer, an order or a name: a business, a day, a hash of
          the line and a number.
Related:  services/prep_done.py (the only writer and reader)
History:  MEH-4821 (creation, Sapir 01/01/2027)
"""

import uuid

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    Column,
    Date,
    ForeignKey,
    Integer,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.utils.clock import utc_now


class PrepDoneMark(UpdatedAt, Base):
    __tablename__ = "prep_done_marks"
    __table_args__ = (
        UniqueConstraint(
            "producer_id", "day", "line_key", name="uq_prep_done_marks_line"
        ),
        CheckConstraint("qty >= 1", name="ck_prep_done_marks_qty"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    producer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    day = Column(Date, nullable=False)
    # hex SHA-256 of the line and of who reads it (services/prep_done.line_key)
    line_key = Column(CHAR(64), nullable=False)
    qty = Column(Integer, nullable=False)
    created_at = Column(UtcDateTime, nullable=False, default=utc_now)
