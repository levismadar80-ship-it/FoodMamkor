"""
Module:   holiday_hours (schemas)
Purpose:  Request and response bodies of the pre-holiday hours reminder
          routes (MEH-4568): the owner's dashboard answer and the signed
          email link's answer.
Does NOT: validate special_hours (schemas.py _special_hours_validator does,
          inside services/holiday_hours.apply_choice).
Related:  app/routers/holiday_hours.py, app/services/holiday_hours.py
History:  MEH-4568 (creation, 11/12/2026)
"""

from typing import Literal

from pydantic import BaseModel, Field

# MEH-4821: named, so scripts/server_lists.py can write it for the site.
HolidayHoursChoice = Literal["as_usual", "closed", "stop"]


class HolidayHoursDay(BaseModel):
    date: str
    holiday: str


class HolidayHoursQuestionOut(BaseModel):
    """The dashboard row. `season` is tishrei / pesach / shavuot."""

    season: str
    days: list[HolidayHoursDay]


class HolidayHoursChoiceIn(BaseModel):
    choice: Literal["as_usual", "closed"]


class HolidayHoursConfirmIn(BaseModel):
    token: str = Field(..., min_length=1, max_length=2048)
    choice: HolidayHoursChoice


class HolidayHoursResultOut(BaseModel):
    """`written` = how many dates were set (0 for «stop», or when the dates
    were already set). `days` = those dates, so the screen names the orders
    of the days really closed (MEH-4467). `orders`: on the email link's
    «closed», how many accepted orders still ahead fall on those days; null
    when they were not counted. A count only: the link is not a sign-in."""

    business_name: str
    choice: str
    written: int
    days: list[str] = []
    orders: int | None = None
