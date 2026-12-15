"""
Module:   mcp_admin_draft_sections
Purpose:  The admin MCP tools for the sections of a DRAFT page beyond its
          details (chunk 3b-1): order hours, special dates, payment, delivery
          costs, opening hours and delivery cities; a product; an event; the
          draft preview link. Each is a preview first, then a confirm with the
          preview's token, on a draft with no owner only.
Touches:  producers (status 'draft', no owner) through
          services/admin_producer_writes.admin_update_producer_row · products
          through routers/producer_claim.add_admin_product · events through
          routers/events.create_event_for · share_links through
          services/share_links.mint_share_code · the admin audit log (one row per
          applied write, in the save's transaction) · the rate-limit store.
Does NOT: publish, approve, delete, send anything, touch a page that is not an
          ownerless draft, or set the diet, allergen or kashrut declarations
          (the owner's own, add_admin_product drops them).
Related:  services/mcp_admin_writes.py (the shared preview/confirm core, the
          lead and draft-details tools) · services/mcp_owner_page_writes.py
          (the owner's tools for the same sections, whose argument shapes
          these reuse) · docs/MCP.md «The admin server».
History:  admin MCP chunk 3b-1 (11/12/2026, refs MEH-2109).
"""

from __future__ import annotations

import uuid
from typing import Any, Callable

from sqlalchemy.orm import Session

from app.models import DeliveryArea, Event, Product
from app.models.share_links import ShareLink
from app.routers.events import VALID_CATEGORIES, _producer_phone, create_event_for
from app.routers.producer_claim import add_admin_product
from app.schemas.catalog import ProductCreate
from app.schemas.events import EventCreate
from app.schemas.producer import ProducerAdminUpdate
from app.services.admin_producer_writes import admin_update_producer_row
from app.services.date_rules import past_date_problem
from app.services.draft_preview import DRAFT_PREVIEW_TTL_DAYS
from app.services.mcp_admin_writes import (
    _admin_preview,
    _apply_write,
    _draft_for_update,
    _draft_links,
    _require_write_scope,
    _row_uuid,
    _shared_with_business,
    _stale_preview,
    _WRITE,
    _CONFIRM_PROPS,
    _UUID,
    _write_token_ok,
)
from app.services.mcp_directory import ToolInputError, site_url
from app.services.registrations import method_problem
from app.utils.clock import israel_iso, utc_now
from app.services.mcp_owner_page import _order_window, _payment, _special_hours
from app.services.mcp_owner_page_writes import (
    PAGE_FIELDS,
    PAGE_WRITE_TOOLS,
    _confirm_flag,
    _known_page_args,
    _page_update,
    _page_validated,
    _product_args,
    _product_data,
    _version,
)
from app.services.share_links import mint_share_code

# Order settings: the owner tool's arguments (PAGE_FIELDS) plus two the owner
# no longer sets herself (opening hours text, the delivery city list).
_ORDER_EXTRA = {
    "opening_hours": "opening_hours",
    "delivery_cities": "delivery_area_cities",
}
ORDER_FIELDS = {**PAGE_FIELDS, **_ORDER_EXTRA}
# A draft product: name, text and price. The declarations (diet, allergens,
# ingredients, storage) are hers and are not arguments here.
DRAFT_PRODUCT_ARGS = (
    "name",
    "description",
    "price_min_ils",
    "price_max_ils",
    "price_unit",
)
EVENT_ARGS = (
    "title",
    "description",
    "event_date",
    "event_time",
    "end_time",
    "location",
    "city",
    "category",
    "price",
    "price_on_request",
    "max_participants",
    "registration_url",
    "registration_method",
)
# Not "site_form": the site's own sign-up form is the owner's to turn on once
# the page is hers (and a priced one is a paid tool), never the admin's.
_METHODS = ("whatsapp", "phone", "external_url", "none")


def _business_id(arguments: dict[str, Any]) -> uuid.UUID:
    return _row_uuid(arguments.get("business_id"), "business_id")


def _business_draft(db: Session, producer_id: uuid.UUID, *, lock: bool) -> Any:
    """``_draft_for_update`` for the business-page sections (order settings,
    products, the preview link): an organizer's draft has none of them."""
    producer = _draft_for_update(db, producer_id, lock=lock)
    if producer.kind != "producer":
        db.rollback()
        raise ToolInputError("Only a business page has this section")
    return producer


def _clean_cities(cities: Any) -> Any:
    """The list as _apply_delivery_cities will store it: trimmed, no blanks,
    each city once. The preview shows this list, so it is what is saved."""
    if not isinstance(cities, list):
        return cities
    out: list[Any] = []
    for city in cities:
        city = city.strip() if isinstance(city, str) else city
        if city == "" or city in out:
            continue
        out.append(city)
    return out


def _check_cities(producer: Any, args: dict[str, Any]) -> None:
    """The schema checks nationwide-XOR-cities on the payload only; here the
    stored row decides, as the admin form's own save does."""
    if not args.get("delivery_cities"):
        return
    if producer.delivery_nationwide:
        raise ToolInputError(
            "This draft delivers nationwide: turn delivery_nationwide off with "
            "admin_update_draft_business before giving a city list"
        )
    if not producer.offers_delivery:
        raise ToolInputError(
            "This draft does not offer delivery: turn offers_delivery on with "
            "admin_update_draft_business before giving a city list"
        )


def _seen_warning(db: Session, producer: Any) -> str | None:
    """The same warning as admin_update_draft_business: a business that
    already has a link to the draft sees the change at once."""
    if not _shared_with_business(db, producer):
        return None
    return (
        "The business already has a link to this draft (a preview or a claim "
        "link): it will see this change. Tell the admin before applying it."
    )


def _order_view(db: Session, producer: Any, args: dict[str, Any]) -> dict[str, Any]:
    """The draft's current values, in the argument names that were sent."""
    full: dict[str, Any] = {
        "order_window": _order_window(producer.order_window),
        "special_hours": _special_hours(producer.special_hours),
        "payment": _payment(producer.payment_info),
        "delivery_fee_ils": producer.delivery_fee,
        "free_delivery_above_ils": producer.free_delivery_above,
        "delivery_min_order_ils": producer.delivery_min_order,
        "opening_hours": producer.opening_hours,
        "delivery_cities": sorted(
            str(c)
            for (c,) in db.query(DeliveryArea.city).filter(
                DeliveryArea.producer_id == producer.id
            )
        ),
    }
    return {key: full[key] for key in args}


# ------------------------------------------------------------ order settings


def _order_args(arguments: dict[str, Any]) -> tuple[Any, dict[str, Any]]:
    """The validated update and its arguments as the preview shows them."""
    data = _page_update(arguments, [])
    for arg, field in _ORDER_EXTRA.items():
        if arg in arguments:
            data[field] = arguments[arg]
    if "delivery_area_cities" in data:
        data["delivery_area_cities"] = _clean_cities(data["delivery_area_cities"])
    if not data:
        raise ToolInputError("Nothing to change: give at least one field")
    validated = _page_validated(ProducerAdminUpdate, data)
    clean = validated.model_dump(exclude_unset=True)
    args = {arg: clean[field] for arg, field in ORDER_FIELDS.items() if field in clean}
    if "special_hours" in args:
        args["special_hours"] = _special_hours(args["special_hours"])
    if "payment" in args:
        args["payment"] = _payment(args["payment"])
    if "order_window" in args:
        args["order_window"] = _order_window(args["order_window"])
    return validated, args


def admin_update_draft_order_settings(
    ctx: Any, arguments: dict[str, Any]
) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", *ORDER_FIELDS})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    validated, args = _order_args(arguments)
    tool = "admin_update_draft_order_settings"
    db: Session = ctx.db
    producer = _business_draft(db, producer_id, lock=confirm)
    try:
        _check_cities(producer, args)
    except ToolInputError:
        db.rollback()
        raise
    before = _order_view(db, producer, args)
    state = {**before, "updated_at": _version(producer)}
    bound = {"business_id": str(producer_id), **args}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Change the order settings of the draft «{producer.name}»: "
            + ", ".join(sorted(args)),
            bound,
            before,
            args,
            bound=state,
            warning=_seen_warning(db, producer),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        db.rollback()
        raise _stale_preview()
    saved = _apply_write(
        ctx,
        token,
        tool,
        ("producer", producer_id),
        lambda tasks: admin_update_producer_row(db, producer_id, validated, tasks),
    )
    return {
        "applied": True,
        "business_id": str(saved.id),
        "after": _order_view(db, saved, args),
        **_draft_links(saved),
    }


# ------------------------------------------------------------------ products


def admin_add_draft_product(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", *DRAFT_PRODUCT_ARGS})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    if "name" not in arguments:
        raise ToolInputError("name is required")
    validated: ProductCreate = _page_validated(
        ProductCreate, _product_data(arguments, [])
    )
    sent = {a for a in DRAFT_PRODUCT_ARGS if a in arguments}
    args = {k: v for k, v in _product_args(validated.model_dump()).items() if k in sent}
    tool = "admin_add_draft_product"
    db: Session = ctx.db
    producer = _business_draft(db, producer_id, lock=confirm)
    count = int(db.query(Product).filter(Product.producer_id == producer_id).count())
    state = {"products": count}
    bound = {"business_id": str(producer_id), **args}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Add the product «{validated.name}» to the draft «{producer.name}» "
            "(no photo, no diet or allergen marks: those are the owner's)",
            bound,
            state,
            {**args, "products": count + 1},
            warning=_seen_warning(db, producer),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        db.rollback()
        raise _stale_preview()
    product = _apply_write(
        ctx,
        token,
        tool,
        ("product", None),
        lambda _tasks: add_admin_product(db, producer_id, validated),
        created=Product,
    )
    return {
        "applied": True,
        "product": {"id": str(product.id), **args},
        **_draft_links(producer),
    }


# -------------------------------------------------------------------- events


def _event_data(arguments: dict[str, Any]) -> dict[str, Any]:
    data = {k: arguments[k] for k in EVENT_ARGS if k in arguments}
    if "category" in data and data["category"] not in VALID_CATEGORIES:
        raise ToolInputError(
            "category must be one of: " + ", ".join(sorted(VALID_CATEGORIES))
        )
    # The schema's default is the site's own sign-up form, which the owner
    # chooses for herself once the page is hers (and a priced one is a paid
    # tool). A draft gets the outside link when one was given, else none.
    data.setdefault(
        "registration_method",
        "external_url" if data.get("registration_url") else "none",
    )
    if data["registration_method"] not in _METHODS:
        raise ToolInputError(
            "registration_method must be one of: " + ", ".join(_METHODS)
        )
    if data.get("price_on_request") and data.get("price"):
        # create_event_for stores 0 for «price on request»: refuse rather
        # than preview a price that would not be saved.
        raise ToolInputError("Give a price or price_on_request, not both")
    return data


def admin_add_draft_event(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", *EVENT_ARGS})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    data = _event_data(arguments)
    validated: EventCreate = _page_validated(EventCreate, data)
    args = {
        k: (v.isoformat() if hasattr(v, "isoformat") else v)
        for k, v in validated.model_dump(include=set(EVENT_ARGS)).items()
        if k in data
    }
    # The save's own checks, here too, so a preview is never issued for an
    # event the confirm would refuse.
    past = past_date_problem(validated.event_date)
    if past:
        raise ToolInputError(past)
    tool = "admin_add_draft_event"
    db: Session = ctx.db
    producer = _draft_for_update(db, producer_id, lock=confirm)
    problem = method_problem(
        validated.registration_method,
        phone=_producer_phone(db, producer_id),
        registration_url=validated.registration_url,
    )
    if problem:
        db.rollback()
        raise ToolInputError(str(problem["message"]))
    count = int(db.query(Event).filter(Event.producer_id == producer_id).count())
    state = {"events": count}
    bound = {"business_id": str(producer_id), **args}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Add the event «{validated.title}» to the draft «{producer.name}» "
            "(it goes live with the page, not before)",
            bound,
            state,
            {**args, "events": count + 1},
            warning=_seen_warning(db, producer),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        db.rollback()
        raise _stale_preview()
    user = ctx.session.user
    out = _apply_write(
        ctx,
        token,
        tool,
        ("event", None),
        lambda tasks: create_event_for(
            db, producer_id, validated, actor=user, background_tasks=tasks
        ),
        created=Event,
    )
    return {
        "applied": True,
        "event": {"id": str(out.id), **args},
        **_draft_links(producer),
    }


# -------------------------------------------------------------- preview link


def admin_create_draft_preview_link(
    ctx: Any, arguments: dict[str, Any]
) -> dict[str, Any]:
    """A 14-day read-only link to the whole draft page, for the admin to send
    the business herself. Nothing is sent from here."""
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id"})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    tool = "admin_create_draft_preview_link"
    db: Session = ctx.db
    # The preview read (routers/producer_draft_preview) shows a business
    # page only: a link to anything else would open nothing.
    producer = _business_draft(db, producer_id, lock=confirm)
    bound = {"business_id": str(producer_id)}
    # A mint moves no column of the page, so the live links count is bound
    # too: the same token cannot mint a second link even if the spent-token
    # store was lost (a deploy).
    live = int(
        db.query(ShareLink)
        .filter(
            ShareLink.producer_id == producer_id,
            ShareLink.scope == "draft_preview",
            ShareLink.expires_at > utc_now(),
        )
        .count()
    )
    state = {"updated_at": _version(producer), "preview_links": live}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Make a {DRAFT_PREVIEW_TTL_DAYS}-day preview link to the draft "
            f"«{producer.name}» (anyone with the link sees the draft; it stops "
            "working when the page is published or claimed)",
            bound,
            None,
            {"preview_link": True},
            bound=state,
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        db.rollback()
        raise _stale_preview()
    user_id = ctx.session.user.id
    minted: dict[str, Any] = {}

    def save(_tasks: Any) -> Any:
        code, expires_at = mint_share_code(
            db,
            producer_id=producer_id,
            scope="draft_preview",
            ttl_days=DRAFT_PREVIEW_TTL_DAYS,
            created_by=user_id,
        )
        db.commit()
        minted.update(code=code, expires_at=expires_at)
        return producer

    _apply_write(ctx, token, tool, ("producer", producer_id), save)
    return {
        "applied": True,
        "business_id": str(producer_id),
        "preview_url": site_url(f"v/{minted['code']}"),
        "expires_at": israel_iso(minted["expires_at"]),
    }


# ------------------------------------------------------------ tool schemas

_OWNER_PAGE_PROPS: dict[str, Any] = PAGE_WRITE_TOOLS[0]["inputSchema"]["properties"]
_ORDER_PROPS: dict[str, Any] = {
    **{k: _OWNER_PAGE_PROPS[k] for k in PAGE_FIELDS},
    "opening_hours": {
        "type": "string",
        "maxLength": 300,
        "description": "Opening hours as shown on the page, e.g. 'Sun-Thu 09:00-18:00, Fri 09:00-14:00'.",
    },
    "delivery_cities": {
        "type": "array",
        "maxItems": 300,
        "items": {"type": "string", "maxLength": 100},
        "description": "The whole list of cities it delivers to (replaces the list).",
    },
}
_PRODUCT_PROPS: dict[str, Any] = {
    "name": {"type": "string", "maxLength": 200},
    "description": {"type": "string", "maxLength": 2000},
    "price_min_ils": {"type": "integer", "minimum": 1, "maximum": 10000},
    "price_max_ils": {"type": "integer", "minimum": 1, "maximum": 10000},
    "price_unit": next(
        t["inputSchema"]["properties"]["price_unit"]
        for t in PAGE_WRITE_TOOLS
        if t["name"] == "create_product"
    ),
}
_TIME = {"type": "string", "maxLength": 5, "description": "HH:MM, 24 hours."}
_EVENT_PROPS: dict[str, Any] = {
    "title": {"type": "string", "maxLength": 300},
    "description": {"type": "string", "maxLength": 2000},
    "event_date": {"type": "string", "format": "date", "maxLength": 10},
    "event_time": _TIME,
    "end_time": _TIME,
    "location": {"type": "string", "maxLength": 300},  # MEH-4443: events.location
    "city": {"type": "string", "maxLength": 100},
    "category": {"type": "string", "enum": sorted(VALID_CATEGORIES)},
    "price": {"type": "integer", "minimum": 0, "maximum": 100000},
    "price_on_request": {"type": "boolean"},
    "max_participants": {"type": "integer", "minimum": 1, "maximum": 10000},
    "registration_url": {"type": "string", "maxLength": 500},
    "registration_method": {
        "type": "string",
        "enum": list(_METHODS),
        "description": (
            "How people sign up. Default: external_url when registration_url "
            "is given, else none (the owner turns on the site's form herself)."
        ),
    },
}
_PREVIEW_NOTE = (
    " Only a draft page with no owner. Without confirm it only returns a "
    "preview and a confirm_token; call it again with confirm=true and the "
    "token to apply it."
)


def _tool(
    name: str, title: str, description: str, props: dict[str, Any], required: list[str]
) -> dict[str, Any]:
    return {
        "name": name,
        "title": title,
        "description": description + _PREVIEW_NOTE,
        "inputSchema": {
            "type": "object",
            "properties": {"business_id": _UUID, **props, **_CONFIRM_PROPS},
            "required": ["business_id", *required],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    }


SECTION_TOOLS: list[dict[str, Any]] = [
    _tool(
        "admin_update_draft_order_settings",
        "Draft page: hours, payment and delivery",
        "Set a draft page's order hours per weekday, special dates, payment, "
        "delivery fee / free-delivery threshold / minimum order, opening hours "
        "text and delivery cities. order_window, special_hours and "
        "delivery_cities replace the whole value.",
        _ORDER_PROPS,
        [],
    ),
    _tool(
        "admin_add_draft_product",
        "Draft page: add a product",
        "Add a product (name, description, price) to a draft page. Diet, "
        "allergen and ingredient marks are the owner's and are not set here.",
        _PRODUCT_PROPS,
        ["name"],
    ),
    _tool(
        "admin_add_draft_event",
        "Draft page: add an event",
        "Add an event to a draft page; it goes live with the page.",
        _EVENT_PROPS,
        ["title", "event_date", "city", "category"],
    ),
    _tool(
        "admin_create_draft_preview_link",
        "Draft page: preview link",
        "Make a 14-day link that shows the whole draft page, for the admin to "
        "send the business. Nothing is sent from here.",
        {},
        [],
    ),
]

SECTION_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "admin_update_draft_order_settings": admin_update_draft_order_settings,
    "admin_add_draft_product": admin_add_draft_product,
    "admin_add_draft_event": admin_add_draft_event,
    "admin_create_draft_preview_link": admin_create_draft_preview_link,
}

__all__ = ["SECTION_HANDLERS", "SECTION_TOOLS"]
