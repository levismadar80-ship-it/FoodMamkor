"""
Module:   product_options (service)
Purpose:  The rules every surface shares about a business's add-on groups
          (MEH-4572): what a dish shows, which picks an order line may carry
          and what they add to one unit's price, and how the owner saves,
          links and marks «אזל» on a group.
Touches:  DB product_option_groups, product_option_links (the owner calls
          only; `choose` and the read helpers write nothing).
Does NOT: trust a price from the client: an option's price is the owner's.
          Does NOT check who is asking: routers/product_options.py does.
Related:  app/services/product_order_create.py::order_lines,
          app/services/product_order_menu_view.py::menu_product,
          app/schemas/product_options.py
History:  MEH-4572 (creation; groups moved from the dish to the business the
          same day, before release)
"""

import uuid
from collections import Counter
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.limits import enforce_cap
from app.models.catalog import Product, ProductOptionGroup, ProductOptionLink
from app.schemas.product_options import (
    MAX_OPTION_GROUPS,
    TOO_MANY_GROUPS_DETAIL,
    ProductOptionGroupIn,
    ProductOptionIn,
)

# Hebrew for the buyer and the owner (routers/CLAUDE.md: detail= in Hebrew).
OPTION_REQUIRED_DETAIL = "צריך לבחור בתוספות של המנה"
OPTION_GONE_DETAIL = "תוספת שנבחרה כבר לא זמינה. צריך לעדכן את ההזמנה"
OPTION_TOO_MANY_DETAIL = "נבחרו יותר תוספות ממה שאפשר במנה הזאת"
GROUP_NOT_FOUND_DETAIL = "קבוצת התוספות לא נמצאה"
OPTION_NOT_FOUND_DETAIL = "התוספת לא נמצאה"
PRODUCT_NOT_FOUND_DETAIL = "המוצר לא נמצא"


class OptionRefused(Exception):
    def __init__(self, detail: str, status_code: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


@dataclass(frozen=True)
class OptionChoice:
    """What a line's picks resolve to: the copy kept on the order line, and
    the agorot they add to one unit."""

    picked: list[dict[str, Any]] = field(default_factory=list)
    extra_agorot: int = 0


def _size_key(name: str | None) -> str:
    return " ".join((name or "").split()).casefold()


def _options(group: ProductOptionGroup) -> list[dict[str, Any]]:
    return list(group.options or [])


def group_dict(group: ProductOptionGroup) -> dict[str, Any]:
    """A group as a dish shows it."""
    return {
        "id": str(group.id),
        "name": group.name,
        "min_select": int(group.min_select),
        "max_select": int(group.max_select),
        "max_per_option": int(group.max_per_option),
        "options": [
            {
                "id": o["id"],
                "name": o["name"],
                "price_agorot": int(o.get("price_agorot", 0)),
                "in_stock": bool(o.get("in_stock", True)),
                "is_default": bool(o.get("is_default", False)),
                "size_prices": dict(o.get("size_prices") or {}),
            }
            for o in _options(group)
        ],
    }


def dish_groups(product: Product) -> list[dict[str, Any]]:
    """The groups a dish uses, in its order."""
    return [group_dict(link.group) for link in product.option_links or [] if link.group]


def option_price(option: dict[str, Any], size_name: str | None) -> int:
    """One unit's price of an option on a dish of this size: the size's own
    price when the owner set one, else the option's price."""
    wanted = _size_key(size_name)
    if wanted:
        for size, price in (option.get("size_prices") or {}).items():
            if _size_key(size) == wanted:
                return int(price)
    return int(option.get("price_agorot", 0))


def choose_options(
    product: Product, size_name: str | None, option_ids: list[UUID]
) -> OptionChoice:
    """The options an order line means, or OptionRefused.

    An id may repeat («פעמיים גבינה»), up to the group's max_per_option.
    Every id must be an in-stock option of a group THIS dish uses; each
    group's count (repeats included) must sit between its min and max.
    """
    wanted = Counter(str(i) for i in option_ids)
    picked: list[dict[str, Any]] = []
    extra = 0
    found: set[str] = set()
    for group in dish_groups(product):
        count = 0
        for option in group["options"]:
            qty = wanted.get(option["id"], 0)
            if qty == 0:
                continue
            found.add(option["id"])
            if not option["in_stock"]:
                raise OptionRefused(OPTION_GONE_DETAIL, 409)
            if qty > group["max_per_option"]:
                raise OptionRefused(OPTION_TOO_MANY_DETAIL, 422)
            count += qty
            price = option_price(option, size_name)
            extra += price * qty
            picked.append(
                {
                    "group": group["name"],
                    "name": option["name"],
                    "price_agorot": price,
                    "qty": qty,
                }
            )
        if count < group["min_select"]:
            raise OptionRefused(OPTION_REQUIRED_DETAIL, 422)
        if count > group["max_select"]:
            raise OptionRefused(OPTION_TOO_MANY_DETAIL, 422)
    if found != set(wanted):
        raise OptionRefused(OPTION_GONE_DETAIL, 409)
    return OptionChoice(picked, extra)


def line_key(option_ids: list[UUID]) -> tuple[str, ...]:
    """The same dish with other picks (or other counts) is another line."""
    return tuple(sorted(str(i) for i in option_ids))


def stored_options(
    options_in: list[ProductOptionIn], before: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """The owner's options as stored: an id this group already had is kept
    once, any other id (or none) gets a fresh one, so an id from another
    group can never be borrowed and one pick never means two rows."""
    known = {o["id"] for o in before}
    used: set[str] = set()

    def keep(value: UUID | None) -> str:
        wanted = str(value) if value is not None else ""
        fresh = wanted if wanted in known and wanted not in used else str(uuid.uuid4())
        used.add(fresh)
        return fresh

    return [
        {
            "id": keep(o.id),
            "name": o.name,
            "price_agorot": o.price_agorot,
            "in_stock": o.in_stock,
            "is_default": o.is_default,
            "size_prices": o.size_prices,
        }
        for o in options_in
    ]


def option_names(groups: list[dict[str, Any]]) -> list[str]:
    """Every public name in the groups (for the AI content check)."""
    return [g["name"] for g in groups] + [
        o["name"] for g in groups for o in g.get("options", [])
    ]


def group_in_names(body: ProductOptionGroupIn) -> list[str]:
    return [body.name] + [o.name for o in body.options]


# --- The owner's side --------------------------------------------------------


def owner_dict(db: Session, group: ProductOptionGroup) -> dict[str, Any]:
    ids = [
        row.product_id
        for row in db.query(ProductOptionLink.product_id)
        .filter(ProductOptionLink.group_id == group.id)
        .order_by(ProductOptionLink.product_id)
    ]
    return {**group_dict(group), "product_ids": [str(i) for i in ids]}


def list_groups(db: Session, producer_id: UUID) -> list[dict[str, Any]]:
    groups = (
        db.query(ProductOptionGroup)
        .filter(ProductOptionGroup.producer_id == producer_id)
        .order_by(ProductOptionGroup.position, ProductOptionGroup.created_at)
        .all()
    )
    return [owner_dict(db, g) for g in groups]


def owned_group(db: Session, producer_id: UUID, group_id: UUID) -> ProductOptionGroup:
    """The group, locked, when this business owns it; else OptionRefused 404
    (not 403: another business's id is not confirmed to exist)."""
    group = (
        db.query(ProductOptionGroup)
        .filter(
            ProductOptionGroup.id == group_id,
            ProductOptionGroup.producer_id == producer_id,
        )
        .with_for_update()
        .first()
    )
    if group is None:
        raise OptionRefused(GROUP_NOT_FOUND_DETAIL, 404)
    return group


def create_group(
    db: Session, producer_id: UUID, body: ProductOptionGroupIn
) -> ProductOptionGroup:
    count = (
        db.query(ProductOptionGroup)
        .filter(ProductOptionGroup.producer_id == producer_id)
        .count()
    )
    enforce_cap(count, "option_groups")
    group = ProductOptionGroup(
        producer_id=producer_id,
        name=body.name,
        min_select=body.min_select,
        max_select=body.max_select,
        max_per_option=body.max_per_option,
        options=stored_options(body.options, []),
        position=count,
    )
    db.add(group)
    db.flush()
    return group


def update_group(group: ProductOptionGroup, body: ProductOptionGroupIn) -> None:
    """Replace the whole group. Order lines already sent keep their own copy
    of the names and prices (product_order_items.options)."""
    group.name = body.name  # type: ignore[assignment]
    group.min_select = body.min_select  # type: ignore[assignment]
    group.max_select = body.max_select  # type: ignore[assignment]
    group.max_per_option = body.max_per_option  # type: ignore[assignment]
    group.options = stored_options(body.options, _options(group))  # type: ignore[assignment]


def set_option_stock(
    group: ProductOptionGroup, option_id: UUID, in_stock: bool
) -> None:
    options = [dict(o) for o in _options(group)]
    for option in options:
        if option["id"] == str(option_id):
            option["in_stock"] = in_stock
            group.options = options  # type: ignore[assignment]
            return
    raise OptionRefused(OPTION_NOT_FOUND_DETAIL, 404)


def _owned_product_ids(db: Session, producer_id: UUID, ids: list[UUID]) -> set[UUID]:
    if not ids:
        return set()
    return {
        row.id
        for row in db.query(Product.id).filter(
            Product.id.in_(ids),
            Product.producer_id == producer_id,
            Product.is_draft.is_(False),
        )
    }


def link_products(
    db: Session, group: ProductOptionGroup, product_ids: list[UUID]
) -> None:
    """Every dish of the business that uses this group, from the group's
    side. A dish newly linked gets the group last in its list; a dish kept
    keeps its place; another business's id is a 404."""
    wanted = list(dict.fromkeys(product_ids))
    owned = _owned_product_ids(db, group.producer_id, wanted)  # type: ignore[arg-type]
    if len(owned) != len(wanted):
        raise OptionRefused(PRODUCT_NOT_FOUND_DETAIL, 404)
    current = {
        link.product_id: link
        for link in db.query(ProductOptionLink).filter(
            ProductOptionLink.group_id == group.id
        )
    }
    for kept_id, link in current.items():
        if kept_id not in owned:
            db.delete(link)
    for product_id in wanted:
        if product_id in current:
            continue
        used = (
            db.query(ProductOptionLink)
            .filter(ProductOptionLink.product_id == product_id)
            .count()
        )
        if used >= MAX_OPTION_GROUPS:
            raise OptionRefused(TOO_MANY_GROUPS_DETAIL, 409)
        db.add(
            ProductOptionLink(product_id=product_id, group_id=group.id, position=used)
        )


def set_product_groups(db: Session, product: Product, group_ids: list[UUID]) -> None:
    """The groups one dish uses, in order. Every id must be a group of the
    dish's own business."""
    owned = {
        row.id
        for row in db.query(ProductOptionGroup.id).filter(
            ProductOptionGroup.id.in_(group_ids or [uuid.uuid4()]),
            ProductOptionGroup.producer_id == product.producer_id,
        )
    }
    if len(owned) != len(group_ids):
        raise OptionRefused(GROUP_NOT_FOUND_DETAIL, 404)
    # Delete, flush, then insert: the new rows can share a primary key with
    # the old ones (the same group at another place).
    for link in list(product.option_links or []):
        db.delete(link)
    db.flush()
    for i, gid in enumerate(group_ids):
        db.add(ProductOptionLink(product_id=product.id, group_id=gid, position=i))
    db.flush()
    db.expire(product, ["option_links"])
