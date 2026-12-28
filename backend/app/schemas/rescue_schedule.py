"""
Module:   rescue_schedule (schemas)
Purpose:  The shape of a pickup point's weekly surprise-bag routine — what the
          business sends, what is stored in producer_locations.rescue_schedule,
          and what the dashboard reads back.
Touches:  No side effects. Pure Pydantic.
Does NOT: publish anything (services/rescue_schedule.py) or check ownership
          (routers/rescue.py).
Related:  backend/alembic/versions/20261124_1530_b7d9f1a3c5e8_meh3703_rescue_schedule.py
          (the column) · app/schemas/rescue.py RescueOfferCreate (the bag each
          scheduled day becomes, whose rules these bounds mirror)
History:  MEH-3703 (creation)
"""

from datetime import date as date_type
from uuid import UUID

from pydantic import BaseModel, Field, StrictInt, model_validator

from app.models.models import RESCUE_MAX_QTY_PER_OFFER
from app.schemas.seen import SeenMixin  # MEH-3625

# Sunday = 1 … Saturday = 64, the products.available_weekdays convention
# (MEH-3618), so one mask means the same days everywhere.
ALL_WEEKDAYS = 127
# How far ahead a day may be skipped. The settings page shows two weeks.
SKIP_DAYS_AHEAD = 14
# How far ahead a holiday or vacation (a range of days, every point at once)
# may be set: a season of holidays, as Too Good To Go's «Special Days».
HOLIDAY_DAYS_AHEAD = 120
# The first day a range may start: tomorrow's bag may already be up and is
# skipped from the strip, which asks before cancelling reservations.
HOLIDAY_FIRST_DAY = 2
# 12 hours: the longest «cancel up to N before pickup» a business is offered.
MAX_CANCEL_MINUTES = 12 * 60
# ₪10,000. A bound, so an absurd price is a 422 at save and never an
# integer overflow in the hourly job (the columns are INTEGER).
MAX_AGOROT = 1_000_000
_HHMM = r"^([01][0-9]|2[0-3]):[0-5][0-9]$"


def weekday_bit(day: date_type) -> int:
    """The mask bit of a date: Sunday 1, Monday 2 … Saturday 64."""
    return 1 << ((day.weekday() + 1) % 7)


class RescueDayHours(BaseModel):
    """One weekday whose pickup window or number of bags differs from the
    routine's (TGTG's Schedule tab sets them per weekday). `weekday` is that
    day's mask bit (Sunday 1 … Saturday 64)."""

    weekday: StrictInt = Field(ge=1, le=64)
    pickup_start: str = Field(pattern=_HHMM)
    pickup_end: str = Field(pattern=_HHMM)
    qty: StrictInt = Field(ge=1, le=RESCUE_MAX_QTY_PER_OFFER)

    @model_validator(mode="after")
    def _one_day(self) -> "RescueDayHours":
        if self.weekday & (self.weekday - 1):
            raise ValueError("יום אחד בכל שורה")
        if self.pickup_end <= self.pickup_start:
            raise ValueError("שעת סיום האיסוף חייבת להיות אחרי שעת ההתחלה")
        return self


class DayPlan(BaseModel):
    """What one date of the routine publishes: its window and its bags."""

    pickup_start: str
    pickup_end: str
    qty: int


class RescueScheduleIn(BaseModel):
    """What the business sets once. Hours are the Israel wall clock."""

    weekdays: StrictInt = Field(ge=1, le=ALL_WEEKDAYS)
    pickup_start: str = Field(pattern=_HHMM)
    pickup_end: str = Field(pattern=_HHMM)
    cancel_minutes: StrictInt = Field(default=60, ge=0, le=MAX_CANCEL_MINUTES)
    qty: StrictInt = Field(ge=1, le=RESCUE_MAX_QTY_PER_OFFER)
    price_agorot: StrictInt = Field(ge=0, le=MAX_AGOROT)
    value_min_agorot: StrictInt | None = Field(default=None, ge=0, le=MAX_AGOROT)
    value_max_agorot: StrictInt | None = Field(default=None, ge=0, le=MAX_AGOROT)
    paused: bool = False
    # Days whose hours or number of bags differ from the line above. A day
    # taken off the routine drops its row here (see _window).
    day_hours: list[RescueDayHours] = Field(default_factory=list, max_length=7)

    @model_validator(mode="after")
    def _window(self) -> "RescueScheduleIn":
        # Same day only: a window past midnight would put the bag on two dates.
        if self.pickup_end <= self.pickup_start:
            raise ValueError("שעת סיום האיסוף חייבת להיות אחרי שעת ההתחלה")
        if (
            self.value_min_agorot is not None
            and self.value_max_agorot is not None
            and self.value_min_agorot > self.value_max_agorot
        ):
            raise ValueError("השווי הנמוך של הסל לא יכול להיות גדול מהשווי הגבוה")
        bits = [d.weekday for d in self.day_hours]
        if len(bits) != len(set(bits)):
            raise ValueError("הוספתם את אותו יום פעמיים. השאירו אותו פעם אחת")
        self.day_hours = sorted(
            (d for d in self.day_hours if self.weekdays & d.weekday),
            key=lambda d: d.weekday,
        )
        return self

    def plan_for(self, day: date_type) -> DayPlan:
        """The window and bags of this date: its weekday's own row, or the
        routine's line."""
        bit = weekday_bit(day)
        own = next((d for d in self.day_hours if d.weekday == bit), None)
        src = own or self
        return DayPlan(
            pickup_start=src.pickup_start, pickup_end=src.pickup_end, qty=src.qty
        )


class RescueScheduleEditIn(SeenMixin, RescueScheduleIn):
    """A save also says what the form was opened with (MEH-3625)."""


class RescueScheduleStored(RescueScheduleIn):
    """The column's JSON: the routine plus the days the business skipped."""

    skip_dates: list[date_type] = Field(
        default_factory=list, max_length=HOLIDAY_DAYS_AHEAD + 2
    )


class RescueSkipRangeIn(BaseModel):
    """A holiday or a vacation: skip (or bring back) every routine day from
    `start` to `end`, at every pickup point of the business that has a
    routine."""

    start: date_type
    end: date_type
    skip: bool = True

    @model_validator(mode="after")
    def _order(self) -> "RescueSkipRangeIn":
        if self.end < self.start:
            raise ValueError("תאריך הסיום חייב להיות אחרי תאריך ההתחלה")
        return self


class RescueScheduleRow(BaseModel):
    """One pickup point on the settings page: its routine, or none."""

    producer_location_id: UUID
    label: str | None = None
    address: str | None = None
    city: str | None = None
    exact: bool
    # False when the routine cannot publish right now (business not approved,
    # town outside the pilot, paid tool closed): the strip then promises nothing.
    publishing: bool = False
    # Days the routine will not publish although they are on it: a bag there
    # was cancelled (by hand or by a skip), and a cancelled day never comes back;
    # or the business rests or is closed that day (no_bag_days, two weeks ahead).
    closed_days: list[date_type] = Field(default_factory=list)
    schedule: RescueScheduleStored | None = None
