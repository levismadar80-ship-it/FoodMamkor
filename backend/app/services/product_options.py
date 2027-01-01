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

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail, detail_text
from app.limits import enforce_cap
from app.models.catalog import (
    Product,
    ProductOptionGroup,
    ProductOptionLink,
    ProductVariant,
)
from app.schemas.product_order_buy import MAX_LINE_OPTIONS
from app.schemas.product_options import (
    MAX_OPTION_GROUPS,
    MAX_SIZE_PRICES,
    OptionGroupProductsIn,
    TOO_MANY_GROUPS_DETAIL,
    ProductOptionGroupIn,
    ProductOptionIn,
)
from app.services.owner_products import mark_owner_edits
from app.services.product_variants import has_stock
from app.services.edit_conflict import (  # MEH-3625
    OPTION_GROUP_LINKED,
    merge_with_newer,
)

# Hebrew for the buyer and the owner (routers/CLAUDE.md: detail= in Hebrew).
OPTION_REQUIRED_DETAIL = api_error_detail(
    "order_option_required", "צריך לבחור תוספות למנה"
)
OPTION_GONE_DETAIL = api_error_detail(
    "order_option_gone", "תוספת שנבחרה כבר לא זמינה. צריך לעדכן את ההזמנה"
)
OPTION_TOO_MANY_DETAIL = api_error_detail(
    "order_option_too_many", "נבחרו יותר תוספות ממה שאפשר במנה הזאת"
)
GROUP_NOT_FOUND_DETAIL = "קבוצת התוספות לא נמצאה"
OPTION_NOT_FOUND_DETAIL = "התוספת לא נמצאה"
PRODUCT_NOT_FOUND_DETAIL = "המוצר לא נמצא"
TOO_MANY_REQUIRED_DETAIL = (
    "המנה מבקשת יותר בחירות חובה ממה שאפשר להזמין. צריך להקטין את המינימום באחת הקבוצות"
)


class OptionRefused(Exception):
    def __init__(self, detail: str | dict[str, Any], status_code: int) -> None:
        super().__init__(detail_text(detail))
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


def _picked_in_advance(option: dict[str, Any]) -> bool:
    """Only a free option (MEH-4467). A paid one ticked before that rule reads
    as not ticked everywhere: the dish, the owner's form, an AI assistant."""
    paid = option.get("price_agorot") or any((option.get("size_prices") or {}).values())
    return bool(option.get("is_default")) and not paid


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
                "is_default": _picked_in_advance(o),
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
                    # MEH-4572 chunk E: the id lets a decline mark it «אזל».
                    "id": str(option["id"]),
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
        .join(Product, Product.id == ProductOptionLink.product_id)
        .filter(ProductOptionLink.group_id == group.id, Product.is_draft.is_(False))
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
    linked: dict[Any, list[str]] = {g.id: [] for g in groups}
    if groups:
        rows = (
            db.query(ProductOptionLink.group_id, ProductOptionLink.product_id)
            .join(Product, Product.id == ProductOptionLink.product_id)
            # MEH-4467: a dish off the menu (a draft) keeps its link but is not
            # listed: the editor could not send it back (_locked_dishes).
            .filter(
                ProductOptionLink.group_id.in_(list(linked)),
                Product.is_draft.is_(False),
            )
            .order_by(ProductOptionLink.product_id)
        )
        for row in rows:
            linked[row.group_id].append(str(row.product_id))
    return [{**group_dict(g), "product_ids": linked[g.id]} for g in groups]


def owned_group(db: Session, producer_id: UUID, group_id: UUID) -> ProductOptionGroup:
    """The group, locked, when this business owns it; else OptionRefused 404
    (not 403: another business's id is not confirmed to exist)."""
    group = (
        db.query(ProductOptionGroup)
        .filter(
            ProductOptionGroup.id == group_id,
            ProductOptionGroup.producer_id == producer_id,
        )
        # Read again under the lock: the session may already hold an older copy.
        .populate_existing()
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
    """Replace the whole group, but for what another window changed and this
    form left alone (MEH-3625). Order lines already sent keep their own copy
    of the names and prices (product_order_items.options)."""
    merged = merge_with_newer(body, group_dict(group), linked=OPTION_GROUP_LINKED)
    newer = body.model_fields_set - merged.model_fields_set
    for name in {"name", "min_select", "max_select", "max_per_option"} - newer:
        setattr(group, name, getattr(merged, name))
    if "options" not in newer:
        group.options = stored_options(merged.options, _options(group))  # type: ignore[assignment]


def carry_size_renames(db: Session, product: Product, renames: dict[str, str]) -> None:
    """A size renamed on a dish keeps its add-on prices (MEH-4467, bug 15).

    size_prices are keyed by the size's name, so a rename alone would drop the
    price back to the option's own. The new name gets the old name's price,
    read from before the save, so two sizes that swap names swap prices.

    The prices are shared by every dish in the group, so a name another dish
    still has is that dish's: its key is never dropped and never overwritten
    (a rename onto it falls back to the other dish's price). A renamed size
    that had no price of its own drops a stale key of its new name. The key
    count stays within MAX_SIZE_PRICES; past it the new name is left out and
    uses the option's own price.
    """
    if not renames:
        return
    group_ids = [link.group_id for link in product.option_links or []]
    if not group_ids:
        return
    # Lock as every other writer of the options does (owned_group), and read
    # the rows fresh: the selectin copy can be older than a stock toggle.
    groups = (
        db.query(ProductOptionGroup)
        .filter(ProductOptionGroup.id.in_(group_ids))
        .order_by(ProductOptionGroup.id)
        .populate_existing()
        .with_for_update()
        .all()
    )
    for group in groups:
        others = [
            link.product_id for link in group.links if link.product_id != product.id
        ]
        others_have = (
            {
                _size_key(name)
                for (name,) in db.query(ProductVariant.name).filter(
                    ProductVariant.product_id.in_(others)
                )
            }
            if others
            else set()
        )
        options = [dict(o) for o in _options(group)]
        changed = False
        for option in options:
            before = dict(option.get("size_prices") or {})
            prices = _carried_prices(before, renames, others_have)
            if prices != before:
                option["size_prices"] = prices
                changed = True
        if changed:
            group.options = options  # type: ignore[assignment]


def _carried_prices(
    before: dict[str, int], renames: dict[str, str], others_have: set[str]
) -> dict[str, int]:
    """One option's size_prices after the renames (see carry_size_renames)."""

    def price_of(name: str) -> int | None:
        return next(
            (p for k, p in before.items() if _size_key(k) == _size_key(name)), None
        )

    touched = {_size_key(n) for pair in renames.items() for n in pair} - others_have
    prices = {k: p for k, p in before.items() if _size_key(k) not in touched}
    for old, new in renames.items():
        price = price_of(old)
        if price is None or _size_key(new) in others_have:
            continue
        if len(prices) >= MAX_SIZE_PRICES:
            continue
        prices[new] = price
    return prices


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


def mark_order_sold_out(
    db: Session, order: Any, product_ids: list[UUID], option_ids: list[UUID]
) -> None:
    """MEH-4572 chunk E: a decline for «אזל המלאי» marks what ran out, so the
    next customer does not order it. Only dishes and add-ons this order holds,
    of its own business, are touched; any other id is left alone (the owner's
    form offers only the order's own). Add-ons sent before ids were copied
    (no "id" in the copy) cannot be named, so they are not offered."""
    in_order = {item.product_id for item in order.items if item.product_id}
    dishes = set(product_ids) & in_order
    if dishes:
        rows = (
            db.query(Product)
            .filter(
                Product.id.in_(dishes),
                Product.producer_id == order.producer_id,
            )
            # Dishes, then groups, each in id order: the order the other
            # lockers here take (_locked_dishes, set_product_groups).
            .order_by(Product.id)
            .with_for_update(of=Product)
            .all()
        )
        for row in rows:
            # MEH-4467: the owner's «אזל», so a sheet sync does not undo it.
            mark_owner_edits(row, {"in_stock": False})
            row.in_stock = False  # type: ignore[assignment]
    picked = {
        str(o.get("id"))
        for item in order.items
        for o in (item.options or [])
        if isinstance(o, dict) and o.get("id")
    }
    wanted = {str(i) for i in option_ids} & picked
    if not wanted:
        return
    groups = (
        db.query(ProductOptionGroup)
        .filter(ProductOptionGroup.producer_id == order.producer_id)
        .order_by(ProductOptionGroup.id)
        .with_for_update()
        .all()
    )
    for group in groups:
        for option in _options(group):
            if option["id"] in wanted:
                set_option_stock(group, UUID(option["id"]), False)


def _linked_drafts(db: Session, group: ProductOptionGroup) -> set[UUID]:
    """The dishes on this group that are off the menu (drafts)."""
    return {
        pid
        for (pid,) in db.query(ProductOptionLink.product_id)
        .join(Product, Product.id == ProductOptionLink.product_id)
        .filter(ProductOptionLink.group_id == group.id, Product.is_draft.is_(True))
    }


def without_linked_drafts(
    db: Session, group: ProductOptionGroup, body: OptionGroupProductsIn
) -> OptionGroupProductsIn:
    """The body with this group's draft dishes taken out of what it sent and
    of what it saw (MEH-4467). The owner's list no longer shows a dish that
    became a draft, so an older tab that still has it would otherwise read as
    a change someone else made, and its save would be refused as a conflict."""
    drafts = _linked_drafts(db, group)
    if not drafts:
        return body
    update: dict[str, Any] = {}
    if "product_ids" in body.model_fields_set:
        update["product_ids"] = [p for p in body.product_ids if p not in drafts]
    seen = dict(body.seen or {})
    if isinstance(seen.get("product_ids"), list):
        names = {str(d) for d in drafts}
        seen["product_ids"] = [p for p in seen["product_ids"] if str(p) not in names]
        update["seen"] = seen
    return body.model_copy(update=update) if update else body


def _locked_dishes(db: Session, producer_id: UUID, ids: list[UUID]) -> set[UUID]:
    """The business's own non-draft dishes among `ids`, locked in id order
    (as _writable_product locks one), so two links at once cannot both pass
    a dish's cap."""
    if not ids:
        return set()
    rows = (
        db.query(Product)
        .filter(
            Product.id.in_(ids),
            Product.producer_id == producer_id,
            Product.is_draft.is_(False),
        )
        .order_by(Product.id)
        # key_share: an order line being added to one of them does not wait
        # for this lock, nor deadlock with it.
        .with_for_update(of=Product, key_share=True)
        .all()
    )
    return {p.id for p in rows}  # type: ignore[misc]


def _required_picks(db: Session, group_ids: list[Any]) -> int:
    if not group_ids:
        return 0
    total = (
        db.query(func.coalesce(func.sum(ProductOptionGroup.min_select), 0))
        .filter(ProductOptionGroup.id.in_(group_ids))
        .scalar()
    )
    return int(total or 0)


def _check_dish_fits(db: Session, group_ids: list[Any]) -> None:
    """A dish cannot use more groups than it shows, nor ask for more picks
    than an order line can carry (it could never be ordered)."""
    if len(group_ids) > MAX_OPTION_GROUPS:
        raise OptionRefused(TOO_MANY_GROUPS_DETAIL, 409)
    if _required_picks(db, group_ids) > MAX_LINE_OPTIONS:
        raise OptionRefused(TOO_MANY_REQUIRED_DETAIL, 409)


def link_products(
    db: Session, group: ProductOptionGroup, product_ids: list[UUID]
) -> None:
    """Every dish of the business that uses this group, from the group's
    side. A dish newly linked gets the group last in its list; a dish kept
    keeps its place; another business's id is a 404."""
    # MEH-4467: a draft already on this group is not listed, so it is neither
    # dropped nor refused here (an older tab may still send it). A draft not
    # on the group yet is still a 404 below: a draft is never newly linked.
    drafts = _linked_drafts(db, group)
    wanted = [pid for pid in dict.fromkeys(product_ids) if pid not in drafts]
    owned = _locked_dishes(db, group.producer_id, wanted)  # type: ignore[arg-type]
    if len(owned) != len(wanted):
        raise OptionRefused(PRODUCT_NOT_FOUND_DETAIL, 404)
    current = {
        link.product_id: link
        for link in db.query(ProductOptionLink).filter(
            ProductOptionLink.group_id == group.id,
            ProductOptionLink.product_id.notin_(drafts),
        )
    }
    for kept_id, link in current.items():
        if kept_id not in owned:
            db.delete(link)
    new = [pid for pid in wanted if pid not in current]
    if not new:
        return
    links: dict[Any, list[Any]] = {pid: [] for pid in new}
    last: dict[Any, int] = {}
    for row in db.query(
        ProductOptionLink.product_id,
        ProductOptionLink.group_id,
        ProductOptionLink.position,
    ).filter(ProductOptionLink.product_id.in_(new)):
        links[row.product_id].append(row.group_id)
        last[row.product_id] = max(last.get(row.product_id, -1), int(row.position))
    for product_id in new:
        _check_dish_fits(db, [*links[product_id], group.id])
        db.add(
            ProductOptionLink(
                product_id=product_id,
                group_id=group.id,
                position=last.get(product_id, -1) + 1,
            )
        )


def set_product_groups(db: Session, product: Product, group_ids: list[UUID]) -> None:
    """The groups one dish uses, in order. Every id must be a group of the
    dish's own business; the groups are locked so a delete cannot race in."""
    if group_ids:
        owned = {
            g.id
            for g in db.query(ProductOptionGroup)
            .filter(
                ProductOptionGroup.id.in_(group_ids),
                ProductOptionGroup.producer_id == product.producer_id,
            )
            .order_by(ProductOptionGroup.id)
            .with_for_update()
        }
        if len(owned) != len(group_ids):
            raise OptionRefused(GROUP_NOT_FOUND_DETAIL, 404)
        _check_dish_fits(db, list(group_ids))
    # Delete, flush, then insert: the new rows can share a primary key with
    # the old ones (the same group at another place).
    for link in list(product.option_links or []):
        db.delete(link)
    db.flush()
    for i, gid in enumerate(group_ids):
        db.add(ProductOptionLink(product_id=product.id, group_id=gid, position=i))
    db.flush()
    db.expire(product, ["option_links"])


def is_in_stock(product: Product) -> bool:
    """False = «אזל», everywhere: the product, every size of it, or a choice
    it requires is out."""
    return has_stock(product) and orderable(product)


def orderable(product: Product) -> bool:
    """False when a group the dish requires cannot be filled from what is in
    stock: every order would be refused, so the dish shows as out (as with
    sizes). «Pick 2» with one sauce left fills only if it may be taken twice
    (MEH-4467 R5)."""
    for group in dish_groups(product):
        left = sum(1 for o in group["options"] if o["in_stock"])
        if left * group["max_per_option"] < group["min_select"]:
            return False
    return True
