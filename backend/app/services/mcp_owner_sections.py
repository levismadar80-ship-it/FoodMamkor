# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner product sections tools PR)
"""
Module:   mcp_owner_sections
Purpose:  The owner's AI tools for how her products are arranged on the page:
          the sections (the dashboard's product groups), which products are in
          each, and the order products appear in.
Touches:  producers.product_groups, products.group_id, products.position,
          only through services/product_organize.py, as the dashboard does ·
          the owner tools' shared write budget.
Does NOT: create, change or delete a product (mcp_owner_page_writes.py), or
          show a draft (MEH-2312).
Related:  routers/product_organize.py · services/mcp_owner_page_writes.py
          (preview, token, save) · docs/MCP.md «Owner tools».
History:  refs MEH-2109 (27/12/2026)
"""

from __future__ import annotations

from typing import Any, Callable
from uuid import UUID

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.limits import MAX_PRODUCT_GROUPS, MAX_PRODUCTS
from app.models import Product
from app.services.product_group_names import check_group_names
from app.schemas.product_organize import (
    MAX_GROUP_NAME,
    GroupMoveIn,
    ProductGroupsIn,
    ProductOrderIn,
)
from app.services import product_organize
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _EDIT_URL, _READ, _require

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok
from app.services.mcp_owner_page_writes import _page_validated, _require_write, _stale
from app.services.mcp_owner_product_setup import _ai_checked
from app.services.owner_products import not_owner_removed
from app.services.producer_me_writes import _lock_producer_updates

_SECTION_KEYS = {"section_id", "name", "served_from", "served_until", "all_day"}


def _page_products(ctx: Any) -> list[Any]:
    """Her products in the order the page starts from: hers, and until she
    sets one, those with a photo first (frontend/lib/product-display-order.js)."""
    rows = list(
        ctx.db.query(Product)
        .filter(
            Product.producer_id == ctx.session.producer.id,
            Product.is_draft.is_(False),
            not_owner_removed(),
        )
        .order_by(
            Product.position.asc().nullslast(), Product.name.asc(), Product.id.asc()
        )
        # Read again after the lock: a session may hold them from before it.
        .populate_existing()
        .all()
    )
    if all(p.position is None for p in rows):
        rows.sort(key=lambda p: not p.image_url)
    return rows


def _as_shown(ctx: Any, rows: list[Any]) -> list[Any]:
    """`rows` as the page lays them out: section by section, then the
    products in none."""
    rank = {s["section_id"]: i for i, s in enumerate(_sections_now(ctx))}
    return sorted(rows, key=lambda p: rank.get(p.group_id, len(rank)))


def _section_view(group: dict[str, Any]) -> dict[str, Any]:
    hours = group.get("hours") or {}
    return {
        "section_id": group.get("id"),
        "name": group["name"],
        "served_from": hours.get("start"),
        "served_until": hours.get("end"),
    }


def _sections_now(ctx: Any) -> list[dict[str, Any]]:
    groups = product_organize.groups_of(ctx.session.producer)
    return [_section_view(g) for g in groups]


def tool_list_my_sections(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_sections takes no arguments")
    _require(ctx, "business:read")
    sections = _sections_now(ctx)
    known = {s["section_id"] for s in sections}
    held: dict[Any, list[dict[str, Any]]] = {}
    for product in _page_products(ctx):
        where = product.group_id if product.group_id in known else None
        held.setdefault(where, []).append(
            {"product_id": str(product.id), "name": product.name}
        )
    return {
        "sections": [
            {**s, "products": held.get(s["section_id"], [])} for s in sections
        ],
        "in_no_section": held.get(None, []),
        "dashboard_url": site_url(_EDIT_URL),
    }


# ------------------------------------------------------ save_sections


def _group_in(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict) or set(raw) - _SECTION_KEYS:
        raise ToolInputError(
            "each section takes section_id, name, served_from, served_until, all_day"
        )
    start, end = raw.get("served_from"), raw.get("served_until")
    out: dict[str, Any] = {"id": raw.get("section_id"), "name": raw.get("name")}
    if raw.get("all_day") is True:
        if start or end:
            raise ToolInputError("Give served_from and served_until, or all_day.")
        out["hours"] = None
    elif start or end:
        out["hours"] = {"start": start, "end": end}
    return out


def _removed_ids(arguments: dict[str, Any]) -> set[str]:
    raw = arguments.get("remove", [])
    if not isinstance(raw, list) or not all(isinstance(r, str) for r in raw):
        raise ToolInputError("remove must be a list of section ids")
    return set(raw)


def _check_all_named(
    now: list[dict[str, Any]], body: ProductGroupsIn, removed: set[str]
) -> None:
    """The save replaces the whole list. A section the app simply forgot must
    not vanish, so one that goes is named in `remove`."""
    names = {str(s["section_id"]): s["name"] for s in now}
    kept = {g.id for g in body.groups if g.id}
    if (kept | removed) - set(names):
        raise ToolInputError("section_id must be an id from list_my_sections")
    if kept & removed:
        raise ToolInputError("A section is both kept and in remove.")
    forgotten = [names[i] for i in names if i not in kept | removed]
    if forgotten:
        raise ToolInputError(
            "These sections are missing from the list: "
            + ", ".join(f"«{n}»" for n in forgotten)
            + ". Send every section in order, or name one in remove."
        )


def _sections_after(
    now: list[dict[str, Any]], body: ProductGroupsIn
) -> list[dict[str, Any]]:
    was = {s["section_id"]: s for s in now}
    after = []
    for g in body.groups:
        view = _section_view(g.model_dump())
        if g.id and "hours" not in g.model_fields_set:
            view |= {k: was[g.id][k] for k in ("served_from", "served_until")}
        after.append(view)
    return after


def _removal_effect(now: list[dict[str, Any]], removed: set[str]) -> str | None:
    if not removed:
        return None
    text = "The products of a removed section stay on the page, in no section."
    timed = [s for s in now if s["section_id"] in removed and s["served_from"]]
    if timed:
        names = ", ".join(f"«{s['name']}»" for s in timed)
        text += f" The serving hours of {names} go too."
    return text


def tool_save_sections(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"sections", "remove"})
    _require_write(ctx)
    raw = arguments.get("sections")
    if not isinstance(raw, list):
        raise ToolInputError("sections must be the whole list, in order")
    body: ProductGroupsIn = _page_validated(
        ProductGroupsIn, {"groups": [_group_in(r) for r in raw]}
    )
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "save_sections"
    removed = _removed_ids(arguments)
    now = _sections_now(ctx)
    _check_all_named(now, body, removed)
    after = _sections_after(now, body)
    args = {"sections": after, "remove": sorted(removed)}
    action = "Change the sections her products are arranged in"
    if not _confirm_flag(arguments):
        if after == now:
            raise ToolInputError("Nothing to change: the sections are already so.")
        preview = _page_preview(
            ctx, tool, action, args, {"sections": now}, {"sections": after}
        )
        preview["effect"] = _removal_effect(now, removed)
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, {"sections": now}, token):
        db.rollback()
        raise _stale()
    checked = _ai_checked(
        ctx,
        tool,
        "60/hour",
        lambda tasks: check_group_names(tasks, producer, ctx.session.user, body),
    )
    _lock_producer_updates(db, producer.id)
    db.refresh(producer, with_for_update=True)
    if not _page_token_ok(ctx, tool, args, {"sections": _sections_now(ctx)}, token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> Any:
        tasks.tasks.extend(checked.tasks)
        return product_organize.replace_groups(db, producer, body)

    saved = _apply(ctx, token, save)
    return _arranged(action, sections=[_section_view(g) for g in saved])


def _arranged(action: str, **extra: Any) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": True,
        "action": action,
        **extra,
        "dashboard_url": site_url(_EDIT_URL),
    }


# ------------------------------------------------------ arrange_products


def _wanted_products(ctx: Any, arguments: dict[str, Any]) -> list[UUID]:
    raw = arguments.get("product_ids")
    body: ProductOrderIn = _page_validated(ProductOrderIn, {"product_ids": raw})
    ids = body.product_ids
    own = {p.id for p in _page_products(ctx)}
    if not ids or len(ids) != len(set(ids)) or set(ids) - own:
        raise ToolInputError(
            "product_ids must be ids from list_my_sections, each once, at least one"
        )
    return ids


def _where_to(arguments: dict[str, Any]) -> str:
    """What to do with the products: a section's id, "none" or "top"."""
    section = arguments.get("section_id")
    asked = [section is not None]
    for flag in ("no_section", "to_top"):
        value = arguments.get(flag, False)
        if not isinstance(value, bool):
            raise ToolInputError(f"{flag} must be true or false")
        asked.append(value)
    if asked.count(True) != 1:
        raise ToolInputError("Give one of section_id, no_section=true or to_top=true.")
    if asked[0]:
        return str(section)
    return "none" if asked[1] else "top"


def tool_arrange_products(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"product_ids", "section_id", "no_section", "to_top"})
    _require_write(ctx)
    db: Session = ctx.db
    producer = ctx.session.producer
    target = _where_to(arguments)
    confirmed = _confirm_flag(arguments)
    if confirmed:
        _lock_producer_updates(db, producer.id)
        db.refresh(producer, with_for_update=True)
    ids = _wanted_products(ctx, arguments)
    if target == "top":
        return _products_to_top(ctx, arguments, ids, confirmed)
    return _products_to_section(ctx, arguments, ids, target, confirmed)


def _products_to_top(
    ctx: Any, arguments: dict[str, Any], ids: list[UUID], confirmed: bool
) -> dict[str, Any]:
    tool = "arrange_products"
    rows = _page_products(ctx)
    by_id = {p.id: p for p in rows}
    now = [p.id for p in rows]
    chosen = set(ids)
    after = [*ids, *(i for i in now if i not in chosen)]
    args = {"product_ids": [str(i) for i in ids], "to_top": True}
    action = "Put these products first, in this order"
    was = [p.id for p in _as_shown(ctx, rows)]
    shown = [p.id for p in _as_shown(ctx, [by_id[i] for i in after])]
    bound = [[str(i), by_id[i].group_id] for i in [*was, *now]]
    if not confirmed:
        if shown == was:
            raise ToolInputError("Nothing to change: they are already first.")
        preview = _page_preview(
            ctx,
            tool,
            action,
            args,
            {"order": [by_id[i].name for i in was]},
            {"order": [by_id[i].name for i in shown]},
            bound=bound,
        )
        preview["effect"] = (
            None
            if shown[: len(ids)] == ids
            else "The page goes section by section, so each is first in its own section."
        )
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, bound, token):
        ctx.db.rollback()
        raise _stale()
    producer_id = ctx.session.producer.id
    saved = _apply(
        ctx,
        token,
        lambda _tasks: product_organize.set_order(
            ctx.db, producer_id, after, include_drafts=False
        ),
    )
    return _arranged(action, order=[p.name for p in _as_shown(ctx, saved)])


def _products_to_section(
    ctx: Any, arguments: dict[str, Any], ids: list[UUID], target: str, confirmed: bool
) -> dict[str, Any]:
    tool = "arrange_products"
    producer = ctx.session.producer
    sections = {s["section_id"]: s for s in _sections_now(ctx)}
    names = {i: s["name"] for i, s in sections.items()}
    group_id = None if target == "none" else target
    if group_id is not None and group_id not in names:
        raise ToolInputError("section_id must be an id from list_my_sections")
    rows = {p.id: p for p in _page_products(ctx)}
    into = names.get(group_id)
    args = {"product_ids": [str(i) for i in ids], "section_id": group_id}
    action = (
        f"Move products to the section «{into}»"
        if into
        else "Take products out of their section"
    )

    def shown(section: Callable[[Product], Any]) -> dict[str, Any]:
        return {
            "products": [
                {
                    "product_id": str(i),
                    "name": rows[i].name,
                    "section": section(rows[i]),
                }
                for i in ids
            ]
        }

    before = shown(lambda p: names.get(p.group_id))
    left = {rows[i].group_id for i in ids} - {group_id}
    # The serving hours are bound too: they decide when it can be ordered.
    bound = [
        sections.get(group_id),
        [[str(i), rows[i].group_id, sections.get(rows[i].group_id)] for i in ids],
    ]
    if not confirmed:
        after = shown(lambda _p: into)
        if after == before:
            raise ToolInputError("Nothing to change: they are already there.")
        preview = _page_preview(ctx, tool, action, args, before, after, bound=bound)
        preview["effect"] = _hours_effect(sections, group_id, left)
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, bound, token):
        ctx.db.rollback()
        raise _stale()
    move = GroupMoveIn(group_id=group_id, product_ids=ids)
    _apply(
        ctx,
        token,
        lambda _tasks: product_organize.assign_many(
            ctx.db, producer, [(move.group_id, move.product_ids)], include_drafts=False
        ),
    )
    return _arranged(action, **shown(lambda _p: into))


def _hours_effect(
    sections: dict[Any, dict[str, Any]], into: str | None, left: set[Any]
) -> str | None:
    """A section's serving hours limit when its products can be ordered
    (services/product_group_hours.py), which its name alone does not say."""
    target = sections.get(into) or {}
    if target.get("served_from"):
        hours = f"{target['served_from']} to {target['served_until']}"
        return (
            f"This section is served from {hours}: a customer who picks an hour "
            "can order them only then."
        )
    if any(sections[i]["served_from"] for i in left if i in sections):
        return "The serving hours of the section they leave no longer limit them."
    return None


# ------------------------------------------------------ tool list

_SECTION_ID = {"type": "string", "maxLength": 36}
_HHMM_FIELD = {"type": "string", "maxLength": 5}

SECTION_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_sections",
        "title": "My product sections",
        "description": (
            "The sections her products are arranged in on the page (such as "
            "breads, cakes), in order, with the products of each in the order "
            "the page shows them, and the products in no section."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "save_sections",
        "title": "Change the product sections",
        "description": (
            "Add, rename or reorder the sections of her page. Send the whole "
            "list in the order she wants: section_id (from list_my_sections) "
            "for one that exists, only a name for a new one. A section that "
            "goes is named in remove; its products stay on the page. "
            "served_from and served_until (HH:MM) are the hours its products "
            "can be ordered for, such as breakfast; left out they stay as they "
            "are, and all_day=true removes them. To put products in a section "
            "use arrange_products. Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "sections": {
                    "type": "array",
                    "maxItems": MAX_PRODUCT_GROUPS,
                    "items": {
                        "type": "object",
                        "properties": {
                            "section_id": _SECTION_ID,
                            "name": {"type": "string", "maxLength": MAX_GROUP_NAME},
                            "served_from": _HHMM_FIELD,
                            "served_until": _HHMM_FIELD,
                            "all_day": {"type": "boolean"},
                        },
                        "required": ["name"],
                        "additionalProperties": False,
                    },
                },
                "remove": {
                    "type": "array",
                    "maxItems": MAX_PRODUCT_GROUPS,
                    "items": _SECTION_ID,
                },
                **_CONFIRM,
            },
            "required": ["sections"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "destructiveHint": True},
    },
    {
        "name": "arrange_products",
        "title": "Move products between sections or to the top",
        "description": (
            "Do one thing with product_ids (from list_my_sections): move them "
            "to a section (section_id), take them out of their section "
            "(no_section=true), or put them first in the order given "
            "(to_top=true; the page goes section by section, so each is first in "
            "its own section; the rest follow as they are now, so send all "
            "of them to set the whole order). Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "product_ids": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": MAX_PRODUCTS,
                    "items": {"type": "string", "maxLength": 40},
                },
                "section_id": _SECTION_ID,
                "no_section": {"type": "boolean"},
                "to_top": {"type": "boolean"},
                **_CONFIRM,
            },
            "required": ["product_ids"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

SECTION_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_sections": tool_list_my_sections,
    "save_sections": tool_save_sections,
    "arrange_products": tool_arrange_products,
}
