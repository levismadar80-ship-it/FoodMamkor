# guard-ok: not in [tool.mypy].files — it imports app/schemas/schemas.py / app/limits.py, which are untyped (5,850 lines, ~190 strict errors) and would be reported as this file's (MEH-3055)
"""
Module:   product_organize (schemas)
Purpose:  Request bodies for the owner's product order and product groups
          (MEH-3055). Every list is capped (MEH-3022) and every refusal is
          Hebrew.
Does NOT: the response side — ProductOut.position/group_id and
          ProducerDetailOut.product_groups live in schemas.py with the rest of
          the public payload.
Related:  app/routers/product_organize.py · app/limits.py MAX_PRODUCT_GROUPS
History:  MEH-3055 (creation); MEH-3477 (moves); MEH-3478 (suggestion out)
"""

from __future__ import annotations

import re
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.limits import (
    MAX_PRODUCT_GROUPS,
    MAX_PRODUCTS,
    PRODUCT_GROUPS_DETAIL,
    cap_list,
)
from app.schemas.schemas import reject_emoji
from app.schemas.seen import SeenMixin
from app.services.sanitization import sanitize_text

MAX_GROUP_NAME = 40

_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
GROUP_HOURS_DETAIL = "שעות ההגשה צריכות להיות בפורמט 07:30, ושעת הסיום אחרי שעת ההתחלה"


class GroupHoursIn(BaseModel):
    """MEH-4572 chunk D: the hours a group's dishes are served («ארוחת בוקר»
    07:00–12:00), on the Israel clock, within one day."""

    model_config = ConfigDict(extra="forbid")

    # No max_length: the pattern check below refuses anything that is not
    # HH:MM, with the Hebrew detail (a length error would be English).
    start: str
    end: str

    @model_validator(mode="after")
    def _check(self) -> GroupHoursIn:
        if (
            not (_HHMM.match(self.start) and _HHMM.match(self.end))
            or self.start >= self.end
        ):
            raise ValueError(GROUP_HOURS_DETAIL)
        return self


class ProductGroupIn(BaseModel):
    # None = a new group; the server mints its id.
    id: str | None = Field(None, max_length=36)
    name: str = Field(..., max_length=200)
    # MEH-4572 chunk D. Left out = keep the group's hours (an older client,
    # the admin's list); null = served whenever the business takes orders.
    hours: GroupHoursIn | None = None
    # The group's icon. Left out = keep what the group has; null = the site
    # matches one by the name; "none" = no icon. The ids live in one place,
    # frontend/lib/product-group-icons.js, which reads an id it does not know
    # as null, so only the shape is checked here.
    icon: str | None = Field(None, pattern=r"^[a-z][a-z-]{1,29}$")

    @field_validator("name")
    @classmethod
    def _clean_name(cls, v: str) -> str:
        # sanitize_text returns plain text since MEH-3317 («&» stays «&»), so
        # no second unescape here: one would revive a semicolon-less entity
        # (&ltimg …&gt) into a live tag.
        cleaned = (sanitize_text(v, max_length=200) or "").strip()
        if not cleaned:
            raise ValueError("שם הקבוצה לא יכול להיות ריק")
        reject_emoji(cleaned)  # MEH-3671
        if len(cleaned) > MAX_GROUP_NAME:
            raise ValueError(f"שם הקבוצה יכול להיות עד {MAX_GROUP_NAME} תווים")
        return cleaned


class ProductGroupsIn(SeenMixin):  # MEH-3625
    """The whole ordered list. Absent ids are deleted, order is list order."""

    groups: list[ProductGroupIn] = Field(..., max_length=MAX_PRODUCT_GROUPS * 2)

    @field_validator("groups", mode="before")
    @classmethod
    def _cap(cls, v: object) -> object:
        return cap_list(v, MAX_PRODUCT_GROUPS, PRODUCT_GROUPS_DETAIL)

    @field_validator("groups")
    @classmethod
    def _unique_names(cls, v: list[ProductGroupIn]) -> list[ProductGroupIn]:
        names = [g.name.strip().casefold() for g in v]
        if len(set(names)) != len(names):
            raise ValueError("יש שתי קבוצות באותו שם")
        ids = [g.id for g in v if g.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("אותה קבוצה מופיעה פעמיים ברשימה")
        return v


class ProductOrderIn(BaseModel):
    """Every product of the business, in the order the owner wants."""

    product_ids: list[UUID] = Field(..., max_length=MAX_PRODUCTS)


class ProductGroupAssignIn(BaseModel):
    group_id: str | None = Field(None, max_length=36)


class GroupMoveIn(BaseModel):
    """MEH-3477: these products go into `group_id` (None = out of any group)."""

    group_id: str | None = Field(None, max_length=36)
    product_ids: list[UUID] = Field(..., min_length=1, max_length=MAX_PRODUCTS)


class GroupMovesIn(BaseModel):
    """MEH-3477: several moves in one write — «העברה לקבוצה» for the products
    the owner marked, and the approval (and undo) of a group suggestion."""

    # One move per group plus one «no group».
    moves: list[GroupMoveIn] = Field(
        ..., min_length=1, max_length=MAX_PRODUCT_GROUPS + 1
    )

    @field_validator("moves")
    @classmethod
    def _each_product_once(cls, v: list[GroupMoveIn]) -> list[GroupMoveIn]:
        ids = [pid for m in v for pid in m.product_ids]
        if len(ids) > MAX_PRODUCTS:
            raise ValueError(f"אפשר להעביר עד {MAX_PRODUCTS} מוצרים בבת אחת")
        if len(set(ids)) != len(ids):
            raise ValueError("אותו מוצר מופיע פעמיים ברשימה")
        return v


class GroupSuggestionOut(BaseModel):
    """MEH-3478: one suggested group. `id` is set when the name matches a group
    the business already has; None = a new group. Nothing is saved."""

    id: str | None
    name: str
    product_ids: list[str]


class GroupSuggestionsOut(BaseModel):
    groups: list[GroupSuggestionOut]
