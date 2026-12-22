# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3430 PR)
"""
Module:   menu_import (schemas)
Purpose:  The menu reader's rows (what the owner reviews) and the publish body
          (what the owner approved). MEH-3430.
Does NOT: validate a product's fields itself — MenuProductIn IS ProductCreate,
          the same validator as the owner's own "add product" form, narrowed
          to the fields the review screen sends.
Related:  app/routers/menu_import.py · app/services/menu_reader.py ·
          app/limits.py MAX_PRODUCTS
History:  MEH-3430 (creation; review: publish accepts only the menu fields);
          MEH-3478 (a row's menu heading rides along as `section`);
          MEH-4554 (a product's sizes ride along as `variants`);
          MEH-4590 (diet labels written on the menu)
"""

from decimal import Decimal
from typing import Literal

from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

from app.limits import MAX_PRODUCTS, MAX_VARIANTS_PER_PRODUCT
from app.models.catalog import VARIANT_NAME_MAX
from app.validation_messages import invalid_value
from app.schemas.product_variants import (
    DUPLICATE_VARIANT_DETAIL,
    clean_variant_name,
)
from app.schemas.catalog import ProductCreate

from app.models.product_orders import PriceUnit  # MEH-2936: one definition

UncertainField = Literal["name", "description", "price", "unit"]
# MEH-4590: a diet label written on the menu; the review screen sends the
# owner's kept ones as the product's is_<label> flags.
DietLabel = Literal[
    "vegan", "vegetarian", "gluten_free", "lactose_free", "no_added_sugar"
]


class MenuSize(BaseModel):
    """MEH-4554: one size or pack of a product, with its own price when the
    menu gives one (None = the product's price). Becomes a ProductVariant."""

    name: str = Field(..., min_length=1, max_length=VARIANT_NAME_MAX)
    price: Decimal | None = Field(
        None, ge=Decimal("1"), le=Decimal("10000"), decimal_places=2
    )

    # REUSES: backend/app/schemas/product_variants.py:clean_variant_name — the
    # sizes editor's name rule, so a menu size is held to the same bar.
    @field_validator("name")
    @classmethod
    def _real_name(cls, value: str) -> str:
        return clean_variant_name(value)


class MenuRow(BaseModel):
    """One product as read from the menu. Nothing is saved yet."""

    name: str
    description: str | None = None
    section: str | None = None
    # None = no readable price on the menu: the row cannot be published until
    # the owner types one (MenuProductIn requires price_min).
    price_min: Decimal | None = None
    price_max: Decimal | None = None
    price_unit: PriceUnit = "unit"
    uncertain: list[UncertainField] = Field(default_factory=list)
    # MEH-4554: two or more sizes, each with its own price («מארז 6 יח' 50,
    # מארז 8 יח' 60»). Empty = one price, as before.
    variants: list[MenuSize] = Field(default_factory=list)
    diet: list[DietLabel] = Field(default_factory=list)


class MenuReadOut(BaseModel):
    rows: list[MenuRow]


# What the review screen sends. Everything else ProductCreate knows (photo,
# ingredients, allergens, low-carb, the legacy price text) is refused, not
# ignored: a photo would skip the MEH-3247 ownership check and ingredients
# the batch text check, and a silent drop would hide that from the caller.
MENU_FIELDS = frozenset(
    {
        "name",
        "description",
        "price_min",
        "price_max",
        "price_unit",
        "section",
        "variants",
        # MEH-4590: the diet labels the reader offered and the owner kept.
        "is_vegan",
        "is_vegetarian",
        "is_gluten_free",
        "is_lactose_free",
        "is_no_added_sugar",
    }
)


class MenuProductIn(ProductCreate):
    # MEH-2924 made ProductCreate's price optional for a product an owner types
    # by hand. A menu row without a readable price stays unpublishable, as the
    # review screen says («הוסיפו מחיר כדי לפרסם») — re-required here.
    price_min: Decimal = Field(..., ge=Decimal("1"), le=Decimal("10000"))
    price_unit: PriceUnit = "unit"
    # MEH-3478: the menu heading the row sat under. Not a product field — the
    # publish route turns it into a product group (or none) and drops it.
    section: str | None = Field(None, max_length=200)
    # MEH-4554: not a product field either — the publish route writes each
    # size as a product_variants row and drops it from the product.
    variants: list[MenuSize] = Field(
        default_factory=list, max_length=MAX_VARIANTS_PER_PRODUCT
    )

    @model_validator(mode="before")
    @classmethod
    def _menu_fields_only(cls, data: Any) -> Any:
        if isinstance(data, dict):
            extra = sorted(set(data) - MENU_FIELDS)
            if extra:
                raise invalid_value(f"fields the menu never sends: {', '.join(extra)}")
        return data

    @model_validator(mode="after")
    def _unique_sizes(self) -> "MenuProductIn":
        # REUSES: backend/app/schemas/product_variants.py:ProductVariantsIn._unique_names
        names = [v.name.casefold() for v in self.variants]
        if len(set(names)) != len(names):
            raise ValueError(DUPLICATE_VARIANT_DETAIL)
        return self


class MenuPublishIn(BaseModel):
    # MEH-3022: bounded — a business never holds more than MAX_PRODUCTS.
    products: list[MenuProductIn] = Field(..., min_length=1, max_length=MAX_PRODUCTS)


class MenuPublishOut(BaseModel):
    created: int
    skipped_duplicates: list[str]
