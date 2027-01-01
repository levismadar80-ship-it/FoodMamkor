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

from collections.abc import Collection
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


@event.listens_for(Product.name, "set", active_history=True)
@event.listens_for(Product.contains_alcohol, "set", active_history=True)
def _keep_the_old_value(*_change: Any) -> None:
    """`active_history` is the point: without it a row whose values had expired
    (after a commit) reaches before_update with no old name to compare."""


@event.listens_for(Product, "before_update")
def _mark_alcohol_on_update(_mapper: Any, _conn: Any, product: Product) -> None:
    attrs = sa_inspect(product).attrs
    old_name = attrs.name.history.deleted
    was_marked = attrs.contains_alcohol.history.deleted
    if old_name or was_marked:
        settle_alcohol(
            product,
            str(old_name[0] if old_name else product.name),
            bool(was_marked[0] if was_marked else product.contains_alcohol),
        )


def settle_alcohol(product: Product, old_name: str, was_marked: bool) -> None:
    """A rename into a drink marks it, and a mark with no strength takes it from
    the name. What this save answered itself (`alcohol_answered`, a set of column
    names from owner_products) stays."""
    answered: Collection[str] = getattr(product, "alcohol_answered", ())
    name = str(product.name)
    if (
        "contains_alcohol" not in answered
        and is_alcoholic_name(name)
        and not is_alcoholic_name(old_name)
    ):
        product.contains_alcohol = True  # type: ignore[assignment]  # a bool into products.contains_alcohol, a Column() field mypy types as Column[bool]
    if not product.contains_alcohol:
        product.alcohol_strong = False  # type: ignore[assignment]  # alcohol_strong is a Column() bool; no drink, so not strong
    elif "alcohol_strong" not in answered and (
        not was_marked or is_strong_name(name) != is_strong_name(old_name)
    ):
        product.alcohol_strong = is_strong_name(name)  # type: ignore[assignment]  # alcohol_strong is a Column() bool; is_strong_name returns a bool


def _fill_alcohol(product: Product, name: str) -> None:
    if product.contains_alcohol is None:
        product.contains_alcohol = is_alcoholic_name(name)
    if not product.contains_alcohol:
        product.alcohol_strong = False  # type: ignore[assignment]  # alcohol_strong is a Column() bool; not a drink, so not strong
    elif product.alcohol_strong is None:
        product.alcohol_strong = is_strong_name(name)
