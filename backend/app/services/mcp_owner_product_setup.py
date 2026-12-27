# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner product setup tools PR)
"""
Module:   mcp_owner_product_setup
Purpose:  Owner MCP tools for how a product is sold: its sizes, its ordering
          limits (days ahead, how many per day, the days it is sold, shipping,
          open for ordering or not) and the add-on groups customers pick from
          (sauces, toppings, «בלי…»). Every write is preview, then confirm.
Touches:  products, product_variants, product_option_groups,
          product_option_links — through the dashboard's own rules
          (product_setup_writes, product_options, the AI check of public
          names) · the owner tools' shared write budget.
Does NOT: change a price of the product itself, its texts or its stock
          (mcp_owner_page_writes.update_product), mark alcohol (the
          dashboard's), or take a producer_id (the business comes from the
          connection).
Related:  routers/product_variants.py · routers/product_order_offer.py ·
          routers/product_options.py · docs/MCP.md «Owner tools».
History:  refs MEH-2109 (27/12/2026)
"""

from __future__ import annotations

from contextlib import contextmanager
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Callable, Iterator
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

from app.limits import MAX_PRODUCTS, MAX_VARIANTS_PER_PRODUCT, enforce_cap
from app.models.catalog import VARIANT_NAME_MAX, Product, ProductOptionGroup
from app.models.product_orders import PRODUCT_LEAD_DAYS_MAX
from app.schemas.product_options import (
    MAX_GROUP_SELECT,
    MAX_OPTIONS_PER_GROUP,
    MAX_PER_OPTION,
    ProductOptionGroupIn,
)
from app.schemas.product_order_offer import ProductsOrderingBulkIn, VariantLimitIn
from app.schemas.product_variants import ProductVariantsIn
from app.services import approved_edit_moderation, product_options, product_restock
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_orders import _orders_enabled
from app.services.mcp_owner_page import _READ, _require
from app.services.mcp_owner_page_writes import (
    _CONFIRM,
    _WRITE,
    _apply,
    _clear_list,
    _confirm_flag,
    _http_message,
    _known_page_args,
    _page_preview,
    _page_token_ok,
    _page_validated,
    _product_id,
    _require_write,
    _stale,
)
from app.services.mcp_paging import OFFSET_SCHEMA, next_offset, offset_of
from app.services.owner_products import own_product_or_404
from app.services.producer_me_writes import _lock_producer_updates
from app.services.product_setup_writes import apply_ordering, replace_variants
from app.utils.weekdays import days_of, mask_of

_PRODUCTS_URL = "producer/dashboard/offer"
_DAYS = ("sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday")
_PER_DAY_MAX = 999
_GROUPS_PAGE = 10
_KEEPS = "Orders already sent stay as they were."

# Argument → products column.
_SETTING_FIELDS = {
    "can_order": "is_orderable",
    "days_ahead": "lead_days",
    "per_day": "daily_limit",
    "sale_days": "available_weekdays",
    "ships": "ships",
}
_SIZE_CLEARABLE = ("price_ils", "per_day")
_SETTING_CLEARABLE = ("days_ahead", "per_day", "sale_days")


# ---------------------------------------------------------------- helpers


@contextmanager
def _refusals() -> Iterator[None]:
    """The dashboard's own refusals, as a tool error (for the preview)."""
    try:
        yield
    except product_options.OptionRefused as refused:
        raise ToolInputError(refused.detail) from None
    except HTTPException as exc:
        raise ToolInputError(_http_message(exc)) from None


def _ils(agorot: Any) -> str | None:
    if agorot is None:
        return None
    return format((Decimal(int(agorot)) / 100).normalize(), "f")


def _agorot(arg: str, value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ToolInputError(f"{arg} must be a number of shekels")
    amount = Decimal(str(value))
    if not amount.is_finite():
        raise ToolInputError(f"{arg} must be a number of shekels")
    return int((amount * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _rows(arguments: dict[str, Any], name: str, allowed: set[str]) -> list[Any]:
    raw = arguments.get(name)
    if not isinstance(raw, list) or not all(isinstance(r, dict) for r in raw):
        raise ToolInputError(f"{name} must be a list of objects")
    for row in raw:
        extra = set(row) - allowed
        if extra:
            raise ToolInputError(f"{name}: unknown field {sorted(extra)[0]}")
    return raw


def _match(
    row: dict[str, Any], id_key: str, current: list[dict[str, Any]], used: set[str]
) -> dict[str, Any]:
    """The existing size or add-on a row means: by its id, else by the same
    name, so an assistant that forgets an id does not delete and re-create it.
    {} for a new one; an id that is not in the list is refused."""
    wanted = row.get(id_key)
    name = str(row.get("name") or "").strip().casefold()
    for known in current:
        same = (
            known[id_key] == str(wanted)
            if wanted is not None
            else known["name"].casefold() == name
        )
        if same and known[id_key] not in used:
            used.add(known[id_key])
            return known
    if wanted is not None:
        raise ToolInputError(f"{id_key} {wanted} is not in the list as it is now.")
    return {}


def _own_product(ctx: Any, arguments: dict[str, Any]) -> Product:
    try:
        return own_product_or_404(
            ctx.db, ctx.session.producer.id, _product_id(arguments)
        )
    except HTTPException:
        raise ToolInputError("No product with that id on this page.") from None


def _check_names(
    ctx: Any, tasks: BackgroundTasks, before: list[str], after: list[str], kind: str
) -> None:
    """New names are public text: the dashboard's own AI check (MEH-4242)."""
    producer = ctx.session.producer
    test_cause = bool(producer.is_test or getattr(ctx.session.user, "is_test", False))
    approved_edit_moderation.check_list(
        tasks, producer, before, after, kind, test_cause
    )


# ------------------------------------------------------ views


def _settings_view(product: Product) -> dict[str, Any]:
    mask = product.available_weekdays
    return {
        "can_order": bool(product.is_orderable),
        "days_ahead": product.lead_days,
        "per_day": product.daily_limit,
        "sale_days": [_DAYS[d] for d in days_of(mask)],  # type: ignore[arg-type]
        "ships": bool(product.ships) and not product.contains_alcohol,
    }


def _sizes_view(product: Product) -> list[dict[str, Any]]:
    return [
        {
            "size_id": str(v.id),
            "name": v.name,
            "price_ils": _ils(v.price_agorot),
            "in_stock": bool(v.in_stock),
            "per_day": v.daily_limit,
        }
        for v in product.variants or []
    ]


def _group_view(group: dict[str, Any], names: dict[str, str]) -> dict[str, Any]:
    """product_options.owner_dict in shekels, its products named."""
    return {
        "group_id": group["id"],
        "name": group["name"],
        "min_select": group["min_select"],
        "max_select": group["max_select"],
        "max_per_option": group["max_per_option"],
        "options": [
            {
                "option_id": o["id"],
                "name": o["name"],
                "price_ils": _ils(o["price_agorot"]),
                "in_stock": o["in_stock"],
                "is_default": o["is_default"],
                "size_prices": [
                    {"size": size, "price_ils": _ils(price)}
                    for size, price in o["size_prices"].items()
                ],
            }
            for o in group["options"]
        ],
        "products": [
            {"product_id": pid, "name": names.get(pid)} for pid in group["product_ids"]
        ],
    }


def _product_names(db: Session, producer_id: Any) -> dict[str, str]:
    rows = db.query(Product.id, Product.name).filter(Product.producer_id == producer_id)
    return {str(row.id): row.name for row in rows}


# ------------------------------------------------------ reads


def tool_get_product_settings(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if set(arguments) - {"product_id"}:
        raise ToolInputError("get_product_settings takes only product_id")
    _require(ctx, "business:read")
    product = _own_product(ctx, arguments)
    return {
        "product_id": str(product.id),
        "name": product.name,
        **_settings_view(product),
        "sizes": _sizes_view(product),
        "addon_groups": [
            {"group_id": g["id"], "name": g["name"]}
            for g in product_options.dish_groups(product)
        ],
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


def tool_list_addon_groups(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if set(arguments) - {"offset"}:
        raise ToolInputError("list_addon_groups takes only offset")
    _require(ctx, "business:read")
    offset = offset_of(arguments)
    producer_id = ctx.session.producer.id
    groups = product_options.list_groups(ctx.db, producer_id)
    page = groups[offset : offset + _GROUPS_PAGE]
    names = _product_names(ctx.db, producer_id) if page else {}
    return {
        "addon_groups": [_group_view(g, names) for g in page],
        "total": len(groups),
        "next_offset": next_offset(offset, len(page), len(groups)),
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


# ------------------------------------------------------ update_product_settings


def _settings_change(arguments: dict[str, Any], clear: list[str]) -> dict[str, Any]:
    """The products columns to write, validated by the dashboard's own shapes."""
    fields: dict[str, Any] = {_SETTING_FIELDS[name]: None for name in clear}
    for name in ("can_order", "ships"):
        if name in arguments:
            if not isinstance(arguments[name], bool):
                raise ToolInputError(f"{name} must be true or false")
            fields[_SETTING_FIELDS[name]] = arguments[name]
    for name, top in (("days_ahead", PRODUCT_LEAD_DAYS_MAX), ("per_day", _PER_DAY_MAX)):
        if name in arguments:
            value = arguments[name]
            if (
                isinstance(value, bool)
                or not isinstance(value, int)
                or not 1 <= value <= top
            ):
                raise ToolInputError(
                    f"{name} must be a whole number from 1 to {top}; to remove "
                    "it, name it in clear"
                )
            fields[_SETTING_FIELDS[name]] = value
    if "sale_days" in arguments:
        days = arguments["sale_days"]
        if not isinstance(days, list) or not days or set(map(str, days)) - set(_DAYS):
            raise ToolInputError(
                "sale_days must name at least one day (sunday … saturday); for "
                "every day, name it in clear"
            )
        fields["available_weekdays"] = mask_of(_DAYS.index(d) for d in days)
    if not fields:
        raise ToolInputError("Nothing to change: give at least one field or clear.")
    if set(fields) - {"available_weekdays"} and not _orders_enabled():
        raise ToolInputError(
            "Only sale_days can change now: ordering on Mehamakor is not open yet."
        )
    return fields


def _own_products(ctx: Any, ids: list[UUID], lock: bool) -> list[Product]:
    query = (
        ctx.db.query(Product)
        .filter(
            Product.id.in_(ids),
            Product.producer_id == ctx.session.producer.id,
            Product.is_draft.is_(False),  # MEH-2312
        )
        .order_by(Product.id)
        .populate_existing()
    )
    rows = (query.with_for_update(of=Product) if lock else query).all()
    if len(rows) != len(set(ids)):
        ctx.db.rollback()
        raise ToolInputError("One of these products is not on this page.")
    return list(rows)


def _refuse_impossible(products: list[Product], fields: dict[str, Any]) -> None:
    """What the dashboard would skip in silence is said here instead."""
    if fields.get("is_orderable"):
        bare = [f"«{p.name}»" for p in products if p.price_min is None]
        if bare:
            raise ToolInputError(
                f"Needs a price before it can be ordered: {', '.join(bare)}"
            )
    if fields.get("ships"):
        alcohol = [f"«{p.name}»" for p in products if p.contains_alcohol]
        if alcohol:
            raise ToolInputError(f"Alcohol cannot be shipped: {', '.join(alcohol)}")


def tool_update_product_settings(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(_SETTING_FIELDS) | {"product_ids", "clear"})
    _require_write(ctx)
    clear = _clear_list(arguments, _SETTING_CLEARABLE)
    fields = _settings_change(arguments, clear)
    # The ids and their count, by the schema of the dashboard's own bulk route.
    ids: list[UUID] = _page_validated(
        ProductsOrderingBulkIn,
        {"product_ids": arguments.get("product_ids") or [], "in_stock": True},
    ).product_ids
    ids = sorted(set(ids))
    shown = [k for k in _SETTING_FIELDS if _SETTING_FIELDS[k] in fields]
    args = {
        "product_ids": [str(i) for i in ids],
        **{k: arguments[k] for k in shown if k in arguments},
        "clear": clear,
    }
    tool = "update_product_settings"

    def view(products: list[Product], change: dict[str, Any]) -> dict[str, Any]:
        after = {
            k: _settings_view(Product(**{_SETTING_FIELDS[k]: v}))[k]
            for k, v in change.items()
        }
        return {
            "products": [
                {
                    "product_id": str(p.id),
                    "name": p.name,
                    **{k: _settings_view(p)[k] for k in shown},
                    **after,
                }
                for p in products
            ]
        }

    def bound(products: list[Product]) -> list[Any]:
        return [
            [str(p.id), _settings_view(p), p.price_min is None, p.contains_alcohol]
            for p in products
        ]

    confirming = _confirm_flag(arguments)
    products = _own_products(ctx, ids, lock=confirming)
    action = f"Change {', '.join(shown)} of {len(products)} product(s)"
    if not confirming:
        _refuse_impossible(products, fields)
        preview = _page_preview(
            ctx,
            tool,
            action,
            args,
            view(products, {}),
            view(products, {k: fields[_SETTING_FIELDS[k]] for k in shown}),
            bound=bound(products),
        )
        preview["effect"] = "It applies to new orders. " + _KEEPS
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, bound(products), token):
        ctx.db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> list[Product]:
        for product in products:
            apply_ordering(product, fields)
        ctx.db.commit()
        if "is_orderable" in fields:
            # REUSES: routers/product_order_offer.py patch_products_ordering —
            # back on the menu tells the buyers who asked (MEH-4000).
            for product in products:
                tasks.add_task(product_restock.take_due, ctx.db, product)
        return products

    saved = _apply(ctx, token, save)
    return {
        "preview": False,
        "applied": True,
        "action": action,
        **view(saved, {}),
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


# ------------------------------------------------------ set_product_sizes


def _sizes_body(
    arguments: dict[str, Any], current: list[dict[str, Any]]
) -> tuple[ProductVariantsIn, list[int | None]]:
    """The whole list as the dashboard sends it, and each size's own limit. A
    field left out of a size she already has keeps its value."""
    allowed = {"size_id", "name", "price_ils", "in_stock", "per_day", "clear"}
    rows = _rows(arguments, "sizes", allowed)
    used: set[str] = set()
    items: list[dict[str, Any]] = []
    limits: list[int | None] = []
    for row in rows:
        known = _match(row, "size_id", current, used)
        merged = {"price_ils": None, "in_stock": True, "per_day": None, **known, **row}
        for name in _clear_list(row, _SIZE_CLEARABLE):
            merged[name] = None
        price = merged["price_ils"]
        if price is not None:
            # A price she already has is the view's own text («18.5»).
            sent = price if "price_ils" in row else float(str(price))
            price = _agorot("price_ils", sent)
        items.append(
            {
                "id": known.get("size_id"),
                "name": merged.get("name"),
                "price_agorot": price,
                "in_stock": merged["in_stock"],
            }
        )
        limits.append(merged["per_day"])
    body: ProductVariantsIn = _page_validated(ProductVariantsIn, {"variants": items})
    for limit in limits:
        # Any id will do: only the limit's own range is being checked.
        _page_validated(VariantLimitIn, {"id": str(UUID(int=0)), "daily_limit": limit})
    return body, limits


def tool_set_product_sizes(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"product_id", "sizes"})
    _require_write(ctx)
    db: Session = ctx.db
    product = _own_product(ctx, arguments)
    confirming = _confirm_flag(arguments)
    if confirming:
        db.refresh(product, with_for_update=True)
        db.expire(product, ["variants"])
    before = _sizes_view(product)
    body, limits = _sizes_body(arguments, before)
    after = [
        {
            "size_id": str(v.id) if v.id else None,
            "name": v.name,
            "price_ils": _ils(v.price_agorot),
            "in_stock": v.in_stock,
            "per_day": limit,
        }
        for v, limit in zip(body.variants, limits)
    ]
    if any(limit is not None for limit in limits) and not _orders_enabled():
        raise ToolInputError("per_day is part of ordering, which is not open yet.")
    args = {"product_id": str(product.id), "sizes": after}
    tool = "set_product_sizes"
    action = f"Set the sizes of «{product.name}»"
    if not confirming:
        with _refusals():
            if after:
                enforce_cap(len(after) - 1, "variants")
        preview = _page_preview(
            ctx, tool, action, args, {"sizes": before}, {"sizes": after}, bound=before
        )
        kept = {row["size_id"] for row in after}
        gone = [f"«{s['name']}»" for s in before if s["size_id"] not in kept]
        preview["effect"] = (
            f"These sizes are removed: {', '.join(gone)}. {_KEEPS}" if gone else None
        )
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, before, token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> Product:
        _check_names(
            ctx,
            tasks,
            [s["name"] for s in before],
            [v.name for v in body.variants],
            "variants",
        )
        for row, limit in zip(replace_variants(db, product, body.variants), limits):
            row.daily_limit = limit  # type: ignore[assignment]
        db.commit()
        db.refresh(product)
        tasks.add_task(product_restock.take_due, db, product)
        return product

    saved = _apply(ctx, token, save, attempts=(tool, "60/hour"))
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "sizes": _sizes_view(saved),
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


# ------------------------------------------------------ add-on groups

_GROUP_FIELDS = ("name", "min_select", "max_select", "max_per_option")
_OPTION_FIELDS = {
    "option_id",
    "name",
    "price_ils",
    "in_stock",
    "is_default",
    "size_prices",
}


def _uuid_arg(arguments: dict[str, Any], name: str) -> UUID:
    try:
        return UUID(str(arguments.get(name)))
    except ValueError:
        raise ToolInputError(f"{name} must be an id from list_addon_groups") from None


def _group(ctx: Any, group_id: UUID) -> ProductOptionGroup:
    """Her group, locked until the transaction ends."""
    try:
        return product_options.owned_group(ctx.db, ctx.session.producer.id, group_id)
    except product_options.OptionRefused:
        ctx.db.rollback()
        raise ToolInputError("No add-on group with that id.") from None


def _size_prices(rows: Any) -> dict[str, int]:
    if not isinstance(rows, list) or not all(
        isinstance(r, dict) and set(r) == {"size", "price_ils"} for r in rows
    ):
        raise ToolInputError("size_prices must be a list of {size, price_ils}")
    return {str(r["size"]): _agorot("size_prices", r["price_ils"]) for r in rows}


def _group_body(
    arguments: dict[str, Any], now: dict[str, Any] | None
) -> ProductOptionGroupIn:
    """The whole group as the dashboard saves it: what was sent, over what
    the group holds now."""
    data: dict[str, Any] = {k: now[k] for k in _GROUP_FIELDS} if now else {}
    data.update({k: arguments[k] for k in _GROUP_FIELDS if k in arguments})
    if "options" in arguments:
        current = [{**o, "option_id": o["id"]} for o in (now or {}).get("options", [])]
        used: set[str] = set()
        options = []
        for row in _rows(arguments, "options", _OPTION_FIELDS):
            known = _match(row, "option_id", current, used)
            option = {k: v for k, v in known.items() if k != "option_id"}
            option["name"] = row.get("name", known.get("name"))
            for key in ("in_stock", "is_default"):
                if key in row:
                    option[key] = row[key]
            if "price_ils" in row:
                option["price_agorot"] = _agorot("price_ils", row["price_ils"])
            if "size_prices" in row:
                option["size_prices"] = _size_prices(row["size_prices"])
            options.append(option)
        data["options"] = options
    elif now:
        data["options"] = now["options"]
    body: ProductOptionGroupIn = _page_validated(ProductOptionGroupIn, data)
    return body


def _write_group(
    ctx: Any,
    group: ProductOptionGroup | None,
    body: ProductOptionGroupIn,
    product_ids: list[UUID] | None,
) -> dict[str, Any]:
    """Write without committing; the group as it now stands."""
    db: Session = ctx.db
    if group is None:
        group = product_options.create_group(db, ctx.session.producer.id, body)
    else:
        product_options.update_group(group, body)
    if product_ids is not None:
        product_options.link_products(db, group, product_ids)
    db.flush()
    return product_options.owner_dict(db, group)


def tool_save_addon_group(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {*_GROUP_FIELDS, "group_id", "options", "product_ids"})
    _require_write(ctx)
    db: Session = ctx.db
    producer = ctx.session.producer
    if not set(arguments) & {*_GROUP_FIELDS, "options", "product_ids"}:
        raise ToolInputError("Nothing to change: give at least one field.")
    group = None
    now = None
    if "group_id" in arguments:
        group = _group(ctx, _uuid_arg(arguments, "group_id"))
        now = product_options.owner_dict(db, group)
    elif _confirm_flag(arguments):
        _lock_producer_updates(db, producer.id)  # one new group per token
    body = _group_body(arguments, now)
    product_ids: list[UUID] | None = None
    if "product_ids" in arguments:
        raw = arguments["product_ids"]
        if not isinstance(raw, list) or len(raw) > MAX_PRODUCTS:
            raise ToolInputError(f"product_ids must be a list of up to {MAX_PRODUCTS}")
        product_ids = [_product_id({"product_id": pid}) for pid in raw]
    names = _product_names(db, producer.id)
    before = _group_view(now, names) if now else None
    args = {
        "group_id": str(group.id) if group else None,
        "group": body.model_dump(mode="json", exclude={"seen"}),
        "product_ids": sorted(map(str, product_ids))
        if product_ids is not None
        else None,
    }
    bound = (
        before
        if before
        else db.query(ProductOptionGroup)
        .filter(ProductOptionGroup.producer_id == producer.id)
        .count()
    )
    tool = "save_addon_group"
    action = f"{'Change' if group else 'Add'} the add-on group «{body.name}»"
    if not _confirm_flag(arguments):
        # The save itself, undone: the preview is exactly what it would leave,
        # and what the dashboard refuses is refused here.
        attempt = db.begin_nested()
        try:
            with _refusals():
                after = _group_view(_write_group(ctx, group, body, product_ids), names)
        finally:
            attempt.rollback()
            db.expire_all()
        kept = {o["option_id"] for o in (before or {}).get("options", [])}
        for option in after["options"]:
            if option["option_id"] not in kept:
                option["option_id"] = None  # it gets its id when saved
        if group is None:
            after["group_id"] = None
        preview = _page_preview(
            ctx, tool, action, args, {"group": before}, {"group": after}, bound=bound
        )
        preview["will_apply"] = {"group": after}
        preview["effect"] = (
            "It changes on every product listed under products. " + _KEEPS
        )
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, bound, token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> dict[str, Any]:
        _check_names(
            ctx,
            tasks,
            product_options.option_names([now]) if now else [],
            product_options.group_in_names(body),
            "option_groups",
        )
        try:
            saved = _write_group(ctx, group, body, product_ids)
        except product_options.OptionRefused as refused:
            raise HTTPException(refused.status_code, refused.detail) from refused
        db.commit()
        return saved

    saved = _apply(ctx, token, save, attempts=(tool, "60/hour"))
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "group": _group_view(saved, names),
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


def tool_set_addon_stock(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"group_id", "option_id", "in_stock"})
    _require_write(ctx)
    in_stock = arguments.get("in_stock")
    if not isinstance(in_stock, bool):
        raise ToolInputError("in_stock must be true or false")
    db: Session = ctx.db
    group = _group(ctx, _uuid_arg(arguments, "group_id"))
    option_id = _uuid_arg(arguments, "option_id")
    now = product_options.owner_dict(db, group)
    option = next((o for o in now["options"] if o["id"] == str(option_id)), None)
    if option is None:
        db.rollback()
        raise ToolInputError("No add-on with that id in this group.")
    args = {
        "group_id": str(group.id),
        "option_id": str(option_id),
        "in_stock": in_stock,
    }
    before = {"name": option["name"], "in_stock": option["in_stock"]}
    after = {**before, "in_stock": in_stock}
    tool = "set_addon_stock"
    action = f"Mark «{option['name']}» {'in stock' if in_stock else 'out of stock'}"
    products = len(now["product_ids"])
    if not _confirm_flag(arguments):
        preview = _page_preview(ctx, tool, action, args, before, after)
        preview["effect"] = f"On all {products} product(s) that use this group."
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, before, token):
        db.rollback()
        raise _stale()

    def save(_tasks: BackgroundTasks) -> None:
        product_options.set_option_stock(group, option_id, in_stock)
        db.commit()

    _apply(ctx, token, save)
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "option": after,
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


def tool_delete_addon_group(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"group_id"})
    _require_write(ctx)
    db: Session = ctx.db
    group = _group(ctx, _uuid_arg(arguments, "group_id"))
    before = _group_view(
        product_options.owner_dict(db, group),
        _product_names(db, ctx.session.producer.id),
    )
    args = {"group_id": str(group.id)}
    tool = "delete_addon_group"
    action = f"Delete the add-on group «{before['name']}»"
    if not _confirm_flag(arguments):
        preview = _page_preview(
            ctx, tool, action, args, {"group": before}, {"group": None}
        )
        preview["effect"] = (
            "It leaves every product listed under products, and cannot be "
            "undone. " + _KEEPS
        )
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, {"group": before}, token):
        db.rollback()
        raise _stale()

    def save(_tasks: BackgroundTasks) -> None:
        db.delete(group)
        db.commit()

    _apply(ctx, token, save)
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "removed": True,
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


# ------------------------------------------------------ tool list

_ID = {"type": "string", "format": "uuid", "maxLength": 36}
_NAME = {"type": "string", "minLength": 1, "maxLength": VARIANT_NAME_MAX}
_PICKS = {"type": "integer", "minimum": 1, "maximum": MAX_GROUP_SELECT}


def _object(properties: dict[str, Any], *required: str) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": properties,
        **({"required": list(required)} if required else {}),
        "additionalProperties": False,
    }


PRODUCT_SETUP_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_product_settings",
        "title": "How a product is sold",
        "description": (
            "One product's sizes (with ids), ordering limits (days ahead, per "
            "day, sale days, shipping) and the add-on groups it uses."
        ),
        "inputSchema": _object({"product_id": _ID}, "product_id"),
        "annotations": _READ,
    },
    {
        "name": "update_product_settings",
        "title": "Change how products are ordered",
        "description": (
            "For one or more products: open or close ordering, how many days "
            "ahead, how many per day, on which days it is sold, whether it "
            "ships. Send only what changes; to remove a limit, name it in "
            "clear. Preview first, then confirm with the token."
        ),
        "inputSchema": _object(
            {
                "product_ids": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": MAX_PRODUCTS,
                    "items": _ID,
                },
                "can_order": {
                    "type": "boolean",
                    "description": "false = shown, but not for ordering.",
                },
                "days_ahead": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": PRODUCT_LEAD_DAYS_MAX,
                },
                "per_day": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": _PER_DAY_MAX,
                    "description": "The most units for one pickup day, all sizes together.",
                },
                "sale_days": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 7,
                    "items": {"type": "string", "enum": list(_DAYS)},
                    "description": "The full list of days it can be ordered for.",
                },
                "ships": {
                    "type": "boolean",
                    "description": "It can be sent anywhere in the country.",
                },
                "clear": {
                    "type": "array",
                    "maxItems": len(_SETTING_CLEARABLE),
                    "items": {"type": "string", "enum": list(_SETTING_CLEARABLE)},
                },
                **_CONFIRM,
            },
            "product_ids",
        ),
        "annotations": _WRITE,
    },
    {
        "name": "set_product_sizes",
        "title": "Set a product's sizes",
        "description": (
            "Replace a product's list of sizes or flavours: read "
            "get_product_settings first and send all of them, in order. A "
            "size left out is removed; [] removes all. Preview first, then "
            "confirm with the token."
        ),
        "inputSchema": _object(
            {
                "product_id": _ID,
                "sizes": {
                    "type": "array",
                    "maxItems": MAX_VARIANTS_PER_PRODUCT,
                    "items": _object(
                        {
                            "size_id": {**_ID, "description": "Of a size she has."},
                            "name": _NAME,
                            "price_ils": {
                                "type": "number",
                                "minimum": 1,
                                "maximum": 10000,
                                "description": "Left out of a new size = the product's own price.",
                            },
                            "in_stock": {"type": "boolean"},
                            "per_day": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": _PER_DAY_MAX,
                                "description": "The most of this size per pickup day.",
                            },
                            "clear": {
                                "type": "array",
                                "maxItems": len(_SIZE_CLEARABLE),
                                "items": {
                                    "type": "string",
                                    "enum": list(_SIZE_CLEARABLE),
                                },
                                "description": "Go back to the product's price, or to no daily limit.",
                            },
                        },
                        "name",
                    ),
                },
                **_CONFIRM,
            },
            "product_id",
            "sizes",
        ),
        "annotations": _WRITE,
    },
    {
        "name": "list_addon_groups",
        "title": "My add-on groups",
        "description": (
            "Her groups of add-ons (sauces, toppings, «without…»): the "
            "options with prices and ids, how many a customer picks, and "
            "which products use each group."
        ),
        "inputSchema": _object({"offset": OFFSET_SCHEMA}),
        "annotations": _READ,
    },
    {
        "name": "save_addon_group",
        "title": "Add or change an add-on group",
        "description": (
            "Add a group of add-ons (no group_id; name and options needed) or "
            "change one. options and product_ids replace the whole list: read "
            "list_addon_groups first. A field left out stays. When only one "
            "add-on ran out, use set_addon_stock. Preview first, then confirm "
            "with the token."
        ),
        "inputSchema": _object(
            {
                "group_id": _ID,
                "name": _NAME,
                "min_select": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": MAX_GROUP_SELECT,
                    "description": "0 = the customer may skip it.",
                },
                "max_select": {**_PICKS, "description": "The most picks in all."},
                "max_per_option": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_PER_OPTION,
                    "description": "How many times one add-on can be picked.",
                },
                "options": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": MAX_OPTIONS_PER_GROUP,
                    "items": _object(
                        {
                            "option_id": {
                                **_ID,
                                "description": "Of an add-on she has.",
                            },
                            "name": _NAME,
                            "price_ils": {
                                "type": "number",
                                "minimum": 0,
                                "maximum": 1000,
                                "description": "Added to one unit; 0 = free.",
                            },
                            "in_stock": {"type": "boolean"},
                            "is_default": {
                                "type": "boolean",
                                "description": "Picked in advance.",
                            },
                            "size_prices": {
                                "type": "array",
                                "maxItems": MAX_VARIANTS_PER_PRODUCT,
                                "description": "Another price for a size, by its name.",
                                "items": _object(
                                    {
                                        "size": _NAME,
                                        "price_ils": {
                                            "type": "number",
                                            "minimum": 0,
                                            "maximum": 1000,
                                        },
                                    },
                                    "size",
                                    "price_ils",
                                ),
                            },
                        },
                        "name",
                    ),
                },
                "product_ids": {
                    "type": "array",
                    "maxItems": MAX_PRODUCTS,
                    "items": _ID,
                    "description": "Every product that offers this group.",
                },
                **_CONFIRM,
            }
        ),
        "annotations": _WRITE,
    },
    {
        "name": "set_addon_stock",
        "title": "An add-on ran out or is back",
        "description": (
            "Mark one add-on out of stock, or back, on every product that "
            "uses its group. Preview first, then confirm with the token."
        ),
        "inputSchema": _object(
            {
                "group_id": _ID,
                "option_id": _ID,
                "in_stock": {"type": "boolean"},
                **_CONFIRM,
            },
            "group_id",
            "option_id",
            "in_stock",
        ),
        "annotations": {**_WRITE, "idempotentHint": True},
    },
    {
        "name": "delete_addon_group",
        "title": "Delete an add-on group",
        "description": (
            "Delete a group of add-ons from every product, for good. Preview "
            "first, then confirm with the token."
        ),
        "inputSchema": _object({"group_id": _ID, **_CONFIRM}, "group_id"),
        "annotations": {**_WRITE, "destructiveHint": True},
    },
]

PRODUCT_SETUP_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_product_settings": tool_get_product_settings,
    "update_product_settings": tool_update_product_settings,
    "set_product_sizes": tool_set_product_sizes,
    "list_addon_groups": tool_list_addon_groups,
    "save_addon_group": tool_save_addon_group,
    "set_addon_stock": tool_set_addon_stock,
    "delete_addon_group": tool_delete_addon_group,
}
