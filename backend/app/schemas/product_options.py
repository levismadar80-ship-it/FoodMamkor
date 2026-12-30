"""
Module:   product_options (schemas)
Purpose:  The shapes of a business's add-on groups (MEH-4572): a group of
          add-ons or removals with how many the buyer may pick, each option
          with its price, a default mark and prices per size. What the
          owner sends and what every read returns.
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

from app.models.catalog import OPTION_NAME_MAX, VARIANT_NAME_MAX
from app.schemas.seen import SeenMixin  # MEH-3625

# Groups one dish shows; options in one group; sizes priced on one option
# (a dish has at most MAX_VARIANTS_PER_PRODUCT sizes); one option's count.
MAX_OPTION_GROUPS = 8
MAX_OPTIONS_PER_GROUP = 15
MAX_SIZE_PRICES = 10
MAX_PER_OPTION = 10
# The most picks one group may ask for or allow; with MAX_OPTION_GROUPS it
# keeps a dish's required picks under an order line's MAX_LINE_OPTIONS (40).
MAX_GROUP_SELECT = 20
# Dishes linked to one group in one request (a business has at most
# MAX_PRODUCTS products, app/limits.py).
MAX_LINKED_PRODUCTS = 500
OPTION_PRICE_MAX_AGOROT = 100_000  # 1,000 shekels on one add-on is past any dish

OPTION_NAME_DETAIL = "צריך לכתוב שם לכל תוספת ולכל קבוצה"
DUPLICATE_OPTION_DETAIL = "אותה תוספת מופיעה פעמיים באותה קבוצה"
DUPLICATE_GROUP_DETAIL = "אותה קבוצה מופיעה פעמיים"
GROUP_RANGE_DETAIL = "מספר הבחירות בקבוצה לא מתאים למספר התוספות בה"
TOO_MANY_GROUPS_DETAIL = f"אפשר עד {MAX_OPTION_GROUPS} קבוצות תוספות למנה"
TOO_MANY_OPTIONS_DETAIL = f"אפשר עד {MAX_OPTIONS_PER_GROUP} תוספות בקבוצה"
TOO_MANY_DEFAULTS_DETAIL = "סומנו מראש יותר תוספות ממה שאפשר לבחור בקבוצה"
PAID_DEFAULT_DETAIL = "תוספת בתשלום שלא חייבים לבחור לא יכולה להיות מסומנת מראש"
SIZE_PRICES_DETAIL = "צריך לבחור גודל מהרשימה לכל מחיר לפי גודל"
TOO_MANY_SIZES_DETAIL = f"אפשר עד {MAX_SIZE_PRICES} מחירים לפי גודל לתוספת"
TOO_MANY_PRODUCTS_DETAIL = f"אפשר לחבר עד {MAX_LINKED_PRODUCTS} מוצרים בבת אחת"

_NAME_CHAR = re.compile(r"[א-תa-zA-Z0-9]")


def _option_name(value: str) -> str:
    cleaned = " ".join(value.split())
    if not _NAME_CHAR.search(cleaned):
        raise ValueError(OPTION_NAME_DETAIL)
    return cleaned


class ProductOptionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # An existing option's id keeps it (an order in a buyer's cart still
    # points at it); None = a new one, and the server gives it an id.
    id: UUID | None = None
    name: str = Field(..., max_length=OPTION_NAME_MAX)
    # Agorot added to one unit. 0 = free, as a removal («בלי בצל») is.
    price_agorot: int = Field(default=0, ge=0, le=OPTION_PRICE_MAX_AGOROT)
    in_stock: bool = True
    # Picked in advance on the business page («לחם לבן»); the buyer can
    # still change it. The server never adds it on its own.
    is_default: bool = False
    # A size's own price for this option, by the size's name as the dish
    # names it («משפחתית»: 800); a size not listed pays price_agorot (Toast
    # matches sizes by name the same way).
    size_prices: dict[str, int] = Field(default_factory=dict)

    _name = field_validator("name")(lambda cls, v: _option_name(v))

    @field_validator("size_prices", mode="before")
    @classmethod
    def _cap_sizes(cls, value: Any) -> Any:
        if isinstance(value, dict) and len(value) > MAX_SIZE_PRICES:
            raise ValueError(TOO_MANY_SIZES_DETAIL)
        return value

    @field_validator("size_prices")
    @classmethod
    def _sizes(cls, value: dict[str, int]) -> dict[str, int]:
        cleaned: dict[str, int] = {}
        seen: set[str] = set()
        for size, price in value.items():
            label = " ".join(size.split())
            if not label or len(label) > VARIANT_NAME_MAX or label.casefold() in seen:
                raise ValueError(SIZE_PRICES_DETAIL)
            seen.add(label.casefold())
            if not 0 <= price <= OPTION_PRICE_MAX_AGOROT:
                raise ValueError(SIZE_PRICES_DETAIL)
            cleaned[label] = price
        return cleaned


class ProductOptionGroupIn(SeenMixin):
    """One group as the owner saves it, whole."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., max_length=OPTION_NAME_MAX)
    # 0 = optional; 1+ = the buyer must pick at least this many.
    min_select: int = Field(default=0, ge=0, le=MAX_GROUP_SELECT)
    # The most picks in the group, counting «פעמיים גבינה» as two.
    max_select: int = Field(default=1, ge=1, le=MAX_GROUP_SELECT)
    max_per_option: int = Field(default=1, ge=1, le=MAX_PER_OPTION)
    options: list[ProductOptionIn] = Field(
        ..., min_length=1, max_length=MAX_OPTIONS_PER_GROUP
    )

    _name = field_validator("name")(lambda cls, v: _option_name(v))

    @field_validator("options", mode="before")
    @classmethod
    def _cap(cls, value: Any) -> Any:
        return cap_list(value, MAX_OPTIONS_PER_GROUP, TOO_MANY_OPTIONS_DETAIL)

    @model_validator(mode="after")
    def _consistent(self) -> "ProductOptionGroupIn":
        names = [o.name.casefold() for o in self.options]
        if len(set(names)) != len(names):
            raise ValueError(DUPLICATE_OPTION_DETAIL)
        most = len(self.options) * self.max_per_option
        if self.min_select > self.max_select or self.min_select > most:
            raise ValueError(GROUP_RANGE_DETAIL)
        if sum(o.is_default for o in self.options) > self.max_select:
            raise ValueError(TOO_MANY_DEFAULTS_DETAIL)
        # MEH-4467: nobody pays for an extra she did not pick. With a paid option
        # among them, no more are ticked in advance than the choices owed.
        ticked = [o for o in self.options if o.is_default]
        if len(ticked) > self.min_select and any(
            o.price_agorot or any(o.size_prices.values()) for o in ticked
        ):
            raise ValueError(PAID_DEFAULT_DETAIL)
        return self


class OptionGroupProductsIn(SeenMixin):
    """Every dish that uses the group, from the group's side («להחיל על…»)."""

    model_config = ConfigDict(extra="forbid")

    product_ids: list[UUID] = Field(
        default_factory=list, max_length=MAX_LINKED_PRODUCTS
    )

    @field_validator("product_ids", mode="before")
    @classmethod
    def _cap(cls, value: Any) -> Any:
        return cap_list(value, MAX_LINKED_PRODUCTS, TOO_MANY_PRODUCTS_DETAIL)


class ProductOptionLinksIn(SeenMixin):
    """The groups one dish uses, in the order the buyer sees them."""

    model_config = ConfigDict(extra="forbid")

    group_ids: list[UUID] = Field(default_factory=list, max_length=MAX_OPTION_GROUPS)

    @field_validator("group_ids", mode="before")
    @classmethod
    def _cap(cls, value: Any) -> Any:
        return cap_list(value, MAX_OPTION_GROUPS, TOO_MANY_GROUPS_DETAIL)

    @model_validator(mode="after")
    def _unique(self) -> "ProductOptionLinksIn":
        if len(set(self.group_ids)) != len(self.group_ids):
            raise ValueError(DUPLICATE_GROUP_DETAIL)
        return self


class OptionStockIn(BaseModel):
    """«אזל» or back in stock, for one option in every dish at once."""

    model_config = ConfigDict(extra="forbid")

    in_stock: bool


class ProductOptionOut(BaseModel):
    id: UUID
    name: str
    price_agorot: int
    in_stock: bool
    is_default: bool = False
    size_prices: dict[str, int] = Field(default_factory=dict)


class ProductOptionGroupOut(BaseModel):
    """A group as a dish shows it (public: the page, the order menu)."""

    id: UUID
    name: str
    min_select: int
    max_select: int
    max_per_option: int = 1
    options: list[ProductOptionOut]


class OwnerOptionGroupOut(ProductOptionGroupOut):
    """A group as its owner manages it: which dishes use it."""

    product_ids: list[UUID]


class OrderLineOptionOut(BaseModel):
    """One option on an order line, as copied when the order was sent."""

    # MEH-4572 chunk E: the option's id, so the owner can mark it «אזל» when
    # she declines. Lines sent before it was copied have none.
    id: str | None = None
    group: str
    name: str
    price_agorot: int
    # How many of it on ONE unit («פעמיים גבינה» = 2). Lines sent before
    # counts existed have none, which means one.
    qty: int = 1
