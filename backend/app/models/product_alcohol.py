# guard-ok: typed below; Sapir adds this file to [tool.mypy].files (pyproject.toml is hers)
"""
Module:   product_alcohol
Purpose:  Marks a product as an alcoholic drink by its name when nobody answered,
          at the moment it is written, whichever way it came in.
Touches:  products.contains_alcohol, products.alcohol_strong (ORM events).
Does NOT: read the name itself (app/alcohol_names.py), or take the owner's
          answer (services/owner_products.py `_alcohol_answer`).
History:  MEH-3218 (creation).
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import event, inspect as sa_inspect

from app.alcohol_names import is_alcoholic_name, is_strong_name
from app.models.catalog import Product


@event.listens_for(Product, "before_insert")
def _mark_alcohol(_mapper: Any, _conn: Any, product: Product) -> None:
    """Every way in (form, admin, MCP, menu import, file, sheet) lands here: a
    drink nobody marked is marked by its name (app/alcohol_names.py), or it
    would be sold with no age question and shown with no warning."""
    _fill_alcohol(product, str(product.name or ""))


@event.listens_for(Product, "before_update")
def _mark_alcohol_on_rename(_mapper: Any, _conn: Any, product: Product) -> None:
    """A rename into a drink marks it too, unless this save carried the owner's
    own answer (`alcohol_answered`, set by owner_products)."""
    old = sa_inspect(product).attrs.name.history.deleted
    if not old or getattr(product, "alcohol_answered", False):
        return
    if is_alcoholic_name(str(product.name)) and not is_alcoholic_name(str(old[0])):
        product.contains_alcohol = True  # type: ignore[assignment]
        product.alcohol_strong = is_strong_name(str(product.name))  # type: ignore[assignment]


def _fill_alcohol(product: Product, name: str) -> None:
    if product.contains_alcohol is None:
        product.contains_alcohol = is_alcoholic_name(name)
    if not product.contains_alcohol:
        product.alcohol_strong = False  # type: ignore[assignment]
    elif product.alcohol_strong is None:
        product.alcohol_strong = is_strong_name(name)
