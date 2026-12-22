"""
Module:   market_stands
Purpose:  The «דוכן בשוק» rows a business enters at registration (MEH-4423,
          business type T9): the market's name, its city and, optionally, the
          days and hours («שישי 8:00–13:00»). At most MAX_MARKET_STANDS.
Touches:  nothing — pure validation. The router writes each stand as a
          producer_locations row with kind='market_stand'.
Does NOT: decide the location mode (place OR delivery OR partner stores OR a
          market stand): schemas/registration.py `_validate_location_mode`
          and the DB CHECK producer_location_mode.
Related:  backend/app/models/catalog.py (ProducerLocation),
          backend/app/routers/auth_register_producer.py (the write),
          alembic 654539e3d1c9 (producers.sells_at_markets).
History:  MEH-4423 (creation).
"""

import re
from typing import Any

from pydantic import BaseModel, Field, field_validator

from app.limits import cap_list
from app.services.sanitization import sanitize_text

MAX_MARKET_STANDS = 5
MAX_MARKET_STANDS_DETAIL = f"אפשר לרשום עד {MAX_MARKET_STANDS} דוכנים"
MARKET_STAND_LABEL_DETAIL = "שם השוק צריך לכלול לפחות 3 אותיות"
MARKET_STAND_CITY_DETAIL = "יש לבחור את העיר של השוק"
MARKET_STAND_REQUIRED_DETAIL = "סימנתם «מוכרים בשוק». הוסיפו לפחות שוק אחד"
# MEH-555 pattern: letters counted after strip.
_LETTER = re.compile(r"[א-תa-zA-Z]")


class MarketStandIn(BaseModel):
    label: str = Field(..., min_length=2, max_length=120)
    city: str = Field(..., max_length=100)
    opening_hours: str | None = Field(default=None, max_length=120)

    @field_validator("label")
    @classmethod
    def _label_letters(cls, v: str) -> str:
        cleaned = (sanitize_text(v, max_length=120) or "").strip()
        if len(_LETTER.findall(cleaned)) < 3:
            raise ValueError(MARKET_STAND_LABEL_DETAIL)
        return cleaned

    @field_validator("city")
    @classmethod
    def _city_required(cls, v: str) -> str:
        cleaned = (sanitize_text(v, max_length=100) or "").strip()
        if not _LETTER.search(cleaned):
            raise ValueError(MARKET_STAND_CITY_DETAIL)
        return cleaned

    @field_validator("opening_hours")
    @classmethod
    def _hours_optional(cls, v: str | None) -> str | None:
        cleaned = (sanitize_text(v, max_length=120) or "").strip()
        return cleaned or None


def cap_market_stands(v: Any) -> Any:
    """`mode="before"` validator body: the Hebrew cap before pydantic's
    English max_length one (MEH-3022). Shared by registration and admin create."""
    return cap_list(v, MAX_MARKET_STANDS, MAX_MARKET_STANDS_DETAIL)


def stands_follow_flag(sells_at_markets: bool, stands: list[Any]) -> list[Any]:
    """The flag and the stand rows are one fact (MEH-4423): the flag needs at
    least one stand (ValueError, Hebrew), and stands sent without the flag are
    dropped rather than written unasked. Returns the stands to keep."""
    if sells_at_markets and not stands:
        raise ValueError(MARKET_STAND_REQUIRED_DETAIL)
    return stands if sells_at_markets else []
