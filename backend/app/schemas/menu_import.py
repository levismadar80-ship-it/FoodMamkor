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
          MEH-4590 (diet labels written on the menu; a WhatsApp catalog:
          `existing`, delivery rows apart, photo and allergens on publish)
"""

from decimal import Decimal
from typing import Literal

from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.limits import (
    MAX_PRODUCTS,
    MAX_VARIANTS_PER_PRODUCT,
    PRODUCT_PRICE_MAX,
    PRODUCT_PRICE_MIN,
)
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
        None, ge=PRODUCT_PRICE_MIN, le=PRODUCT_PRICE_MAX, decimal_places=2
    )

    # REUSES: backend/app/schemas/product_variants.py:clean_variant_name — the
    # sizes editor's name rule, so a menu size is held to the same bar.
    @field_validator("name")
    @classmethod
    def _real_name(cls, value: str) -> str:
        return clean_variant_name(value)


class MenuExisting(BaseModel):
    """MEH-4590: the product of her page a read row looks like."""

    id: UUID
    name: str
    price_min: Decimal | None = None
    price_max: Decimal | None = None
    # True: publish skips the row unless she picks «update». False: the names
    # are only close, so the row is added unless she says it is the same one.
    same_name: bool
    # A product sold in sizes is updated in its own form: one read price
    # cannot say which size it belongs to.
    can_update: bool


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
    existing: MenuExisting | None = None
    # MEH-4821: a product list may say a product is out of stock.
    in_stock: bool = True


class MenuDeliveryRow(BaseModel):
    """MEH-4590: a «משלוח לגדרה 35» / «איסוף עצמי» row of a catalog. Not a
    product: the owner adds it on the delivery card. Nothing is saved here."""

    name: str
    fee: Decimal | None = None
    pickup: bool = False
    # The places in the name our city list knows; the rest she picks herself.
    cities: list[str] = Field(default_factory=list)


class MenuReadOut(BaseModel):
    rows: list[MenuRow]
    delivery: list[MenuDeliveryRow] = Field(default_factory=list)
    # MEH-4821: the product list was longer than one read takes.
    rows_capped: bool = False


# What the review screen sends. Everything else ProductCreate knows
# (ingredients, low-carb, the legacy price text) is refused, not ignored:
# ingredients would skip the batch text check, and a silent drop would hide
# that from the caller. The photo passes the MEH-3247 ownership check in the
# publish route.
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
        # MEH-4590: her own photo, the allergens she ticked, and the product
        # this row updates instead of adding.
        "image_url",
        "allergens",
        "update_id",
        # MEH-4821: a product list may say it is out of stock.
        "in_stock",
    }
)


class MenuProductIn(ProductCreate):
    # MEH-2924 made ProductCreate's price optional for a product an owner types
    # by hand. A menu row without a readable price stays unpublishable, as the
    # review screen says («הוסיפו מחיר כדי לפרסם») — re-required here.
    price_min: Decimal = Field(..., ge=PRODUCT_PRICE_MIN, le=PRODUCT_PRICE_MAX)
    price_unit: PriceUnit = "unit"
    # MEH-3478: the menu heading the row sat under. Not a product field — the
    # publish route turns it into a product group (or none) and drops it.
    section: str | None = Field(None, max_length=200)
    # MEH-4554: not a product field either — the publish route writes each
    # size as a product_variants row and drops it from the product.
    variants: list[MenuSize] = Field(
        default_factory=list, max_length=MAX_VARIANTS_PER_PRODUCT
    )
    # MEH-4590: not a product field — the id of her product to update with this
    # row's price (and what is empty on it), instead of adding a new one.
    update_id: UUID | None = None
    # MEH-4821: «לא» in a product list's stock column.
    in_stock: bool = True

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

    @model_validator(mode="after")
    def _one_update_each(self) -> "MenuPublishIn":
        ids = [p.update_id for p in self.products if p.update_id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("שתי שורות מעדכנות את אותו מוצר. השאירו אחת מהן.")
        return self


class MenuPublishOut(BaseModel):
    created: int
    updated: int = 0
    skipped_duplicates: list[str]
