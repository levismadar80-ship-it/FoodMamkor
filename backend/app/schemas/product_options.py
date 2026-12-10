"""
Module:   product_options (schemas)
Purpose:  The shapes of a dish's options (MEH-4572): groups of add-ons and
          removals, each with how many the buyer may pick, each option with
          its price. What the owner sends (the whole list) and what every
          read returns.
Touches:  No side effects. Pure Pydantic.
Does NOT: price an order line (services/product_options.py).
Related:  app/routers/product_options.py, app/models/catalog.py::Product.option_groups
History:  MEH-4572 (creation)
"""

import re
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.limits import cap_list

OPTION_NAME_MAX = 40
MAX_OPTION_GROUPS = 8
MAX_OPTIONS_PER_GROUP = 15
OPTION_PRICE_MAX_AGOROT = 100_000  # 1,000 shekels on one add-on is past any dish

OPTION_NAME_DETAIL = "צריך לכתוב שם לכל תוספת ולכל קבוצה"
DUPLICATE_OPTION_DETAIL = "אותה תוספת מופיעה פעמיים באותה קבוצה"
DUPLICATE_GROUP_DETAIL = "אותה קבוצה מופיעה פעמיים"
GROUP_RANGE_DETAIL = "מספר הבחירות בקבוצה לא מתאים למספר התוספות בה"
TOO_MANY_GROUPS_DETAIL = f"אפשר עד {MAX_OPTION_GROUPS} קבוצות תוספות למנה"
TOO_MANY_OPTIONS_DETAIL = f"אפשר עד {MAX_OPTIONS_PER_GROUP} תוספות בקבוצה"

_NAME_CHAR = re.compile(r"[א-תa-zA-Z0-9]")


def _clean_name(value: str) -> str:
    cleaned = " ".join(value.split())
    if not _NAME_CHAR.search(cleaned):
        raise ValueError(OPTION_NAME_DETAIL)
    return cleaned


class ProductOptionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # An existing option's id keeps it (an order in the buyer's cart still
    # points at it); None = a new one, and the server gives it an id.
    id: UUID | None = None
    name: str = Field(..., max_length=OPTION_NAME_MAX)
    # Agorot added to one unit. 0 = free, as a removal («בלי בצל») is.
    price_agorot: int = Field(default=0, ge=0, le=OPTION_PRICE_MAX_AGOROT)
    in_stock: bool = True

    _name = field_validator("name")(lambda cls, v: _clean_name(v))


class ProductOptionGroupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID | None = None
    name: str = Field(..., max_length=OPTION_NAME_MAX)
    # 0 = optional; 1+ = the buyer must pick at least this many.
    min_select: int = Field(default=0, ge=0, le=MAX_OPTIONS_PER_GROUP)
    max_select: int = Field(default=1, ge=1, le=MAX_OPTIONS_PER_GROUP)
    options: list[ProductOptionIn] = Field(..., min_length=1, max_length=MAX_OPTIONS_PER_GROUP)

    _name = field_validator("name")(lambda cls, v: _clean_name(v))

    @field_validator("options", mode="before")
    @classmethod
    def _cap(cls, value: Any) -> Any:
        return cap_list(value, MAX_OPTIONS_PER_GROUP, TOO_MANY_OPTIONS_DETAIL)

    @model_validator(mode="after")
    def _consistent(self) -> "ProductOptionGroupIn":
        names = [o.name.casefold() for o in self.options]
        if len(set(names)) != len(names):
            raise ValueError(DUPLICATE_OPTION_DETAIL)
        if self.min_select > self.max_select or self.min_select > len(self.options):
            raise ValueError(GROUP_RANGE_DETAIL)
        return self


class ProductOptionsIn(BaseModel):
    """The whole list, in the order the buyer sees it. Empty = no options."""

    model_config = ConfigDict(extra="forbid")

    groups: list[ProductOptionGroupIn] = Field(default_factory=list, max_length=MAX_OPTION_GROUPS)

    @field_validator("groups", mode="before")
    @classmethod
    def _cap(cls, value: Any) -> Any:
        return cap_list(value, MAX_OPTION_GROUPS, TOO_MANY_GROUPS_DETAIL)

    @model_validator(mode="after")
    def _unique_groups(self) -> "ProductOptionsIn":
        names = [g.name.casefold() for g in self.groups]
        if len(set(names)) != len(names):
            raise ValueError(DUPLICATE_GROUP_DETAIL)
        return self


class ProductOptionOut(BaseModel):
    id: UUID
    name: str
    price_agorot: int
    in_stock: bool


class ProductOptionGroupOut(BaseModel):
    id: UUID
    name: str
    min_select: int
    max_select: int
    options: list[ProductOptionOut]


class ProductOptionsOut(BaseModel):
    groups: list[ProductOptionGroupOut]


class OrderLineOptionOut(BaseModel):
    """One option on an order line, as copied when the order was sent."""

    group: str
    name: str
    price_agorot: int
