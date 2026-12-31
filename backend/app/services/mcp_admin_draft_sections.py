"""
Module:   mcp_admin_draft_sections
Purpose:  The admin MCP tools for the sections of a DRAFT page beyond its
          details (chunk 3b-1): order hours, special dates, payment, delivery
          costs, opening hours and delivery cities; add, edit or remove a
          product or an event; the logo and gallery from links to pictures on
          the web; the draft preview link. Each is a preview first, then a confirm with the
          preview's token, on a draft with no owner only.
Touches:  producers (status 'draft', no owner) through
          services/admin_producer_writes.admin_update_producer_row · products
          through routers/producer_claim.add_admin_product · events through
          routers/events.create_event_for · share_links through
          services/share_links.mint_share_code · Cloudinary (a picture link is
          fetched by Cloudinary, never by this server; removed pictures are
          deleted) · the admin audit log (one row per
          applied write, in the save's transaction) · the rate-limit store.
Does NOT: publish, approve, delete a page, send anything, touch a page that is not an
          ownerless draft, or set the diet, allergen or kashrut declarations
          (the owner's own, add_admin_product drops them).
Related:  services/mcp_admin_writes.py (the shared preview/confirm core, the
          lead and draft-details tools) · services/mcp_owner_page_writes.py
          (the owner's tools for the same sections, whose argument shapes
          these reuse) · docs/MCP.md «The admin server».
History:  admin MCP chunk 3b-1 (11/12/2026, refs MEH-2109). Edit/remove of
          products and events, and pictures by link (16/12/2026).
"""

from __future__ import annotations

import hashlib
import logging
import uuid
from concurrent.futures import Future, ThreadPoolExecutor, wait
from types import SimpleNamespace
from typing import Any, Callable

from fastapi import HTTPException
from limits import parse as parse_limit
from sqlalchemy.orm import Session

from app.config import settings
from app.constants import EVENT_CATEGORY_KEYS
from app.database import SessionLocal
from app.limits import MAX_GALLERY_IMAGES
from app.models import DeliveryArea, Event, Product
from app.models.share_links import ShareLink
from app.rate_limit import limiter
from app.services.event_writes import (
    _producer_phone,
    create_event_for,
    delete_event_row,
    update_event_row,
)
from app.routers.producer_claim import add_admin_product, remove_admin_product
from app.routers.upload import store_in_own_folder
from app.schemas.catalog import ProductCreate, ProductUpdate
from app.schemas.events import EventCreate, EventUpdate
from app.schemas.producer import ProducerAdminUpdate
from app.schemas.schemas import _image_url_validator
from app.services.admin_producer_writes import admin_update_producer_row
from app.services.date_rules import past_date_problem
from app.services.draft_preview import DRAFT_PREVIEW_TTL_DAYS
from app.services.mcp_admin_writes import (
    _CONFIRM_PROPS,
    _UUID,
    _WRITE,
    _admin_http_message,
    _admin_preview,
    _altered_warning,
    _apply_write,
    _draft_for_update,
    _draft_links,
    _hit,
    _joined,
    _require_write_scope,
    _row_uuid,
    _shared_with_business,
    _stale_preview,
    _write_token_ok,
)
from app.services.mcp_confirm_token import dry_run
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import (
    _order_window,
    _payment,
    _product_view,
    _special_hours,
)
from app.services.mcp_owner_page_writes import (
    PAGE_FIELDS,
    PAGE_WRITE_TOOLS,
    _confirm_flag,
    _known_page_args,
    _mirror_single_price,
    _page_update,
    _page_validated,
    _product_args,
    _product_data,
    _version,
)
from app.services.owner_products import apply_product_update
from app.services.page_contradictions import product_warning
from app.services.registrations import method_problem
from app.services.share_links import mint_share_code
from app.utils.clock import israel_iso, utc_now

logger = logging.getLogger(__name__)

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
        "order_days_ahead": producer.order_lead_days,  # MEH-4145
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


def _order_args(arguments: dict[str, Any], producer: Any) -> tuple[Any, dict[str, Any]]:
    """The validated update and its arguments as the preview shows them."""
    data = _page_update(arguments, [], producer)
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
    tool = "admin_update_draft_order_settings"
    db: Session = ctx.db
    producer = _business_draft(db, producer_id, lock=confirm)
    try:
        validated, args = _order_args(arguments, producer)
        _check_cities(producer, args)
    except ToolInputError:
        db.rollback()
        raise
    before = _order_view(db, producer, args)
    state = {**before, "updated_at": _version(producer)}
    bound = {"business_id": str(producer_id), **args}
    if not confirm:
        after = dry_run(
            db,
            lambda tasks: admin_update_producer_row(
                db, producer_id, validated, tasks, dry_run=True
            ),
            lambda row: _order_view(db, row, args),
            _admin_http_message,
        )
        return _admin_preview(
            ctx,
            tool,
            f"Change the order settings of the draft «{producer.name}»: "
            + ", ".join(sorted(args)),
            bound,
            before,
            after,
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
        row = dry_run(
            db,
            lambda _tasks: add_admin_product(db, producer_id, validated, dry_run=True),
            _product_state,
            _admin_http_message,
        )
        after = {k: row[k] for k in args}
        return _admin_preview(
            ctx,
            tool,
            f"Add the product «{validated.name}» to the draft «{producer.name}» "
            "(no photo, no diet or allergen marks: those are the owner's)",
            bound,
            state,
            {**after, "products": count + 1},
            warning=_joined(
                _seen_warning(db, producer),
                _altered_warning(args, after),
                product_warning(producer, validated.model_dump()),
            ),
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
    if "category" in data and data["category"] not in EVENT_CATEGORY_KEYS:
        raise ToolInputError(
            "category must be one of: " + ", ".join(sorted(EVENT_CATEGORY_KEYS))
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


def _no_sign_up_note(args: dict[str, Any], after: dict[str, Any]) -> str | None:
    """Why a cap or a link was dropped (routers/events._drop_signup_fields)."""
    if any(
        args.get(k) and not after.get(k)
        for k in ("max_participants", "registration_url")
    ):
        return (
            "An event with registration_method 'none' keeps no participant cap "
            "and no sign-up link: choose whatsapp, phone or external_url to "
            "keep them."
        )
    return None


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
    past = past_date_problem(validated.event_date, at=validated.event_time)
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
    user = ctx.session.user
    if not confirm:
        row = dry_run(
            db,
            lambda tasks: create_event_for(
                db,
                producer_id,
                validated,
                actor=user,
                background_tasks=tasks,
                dry_run=True,
            ),
            _event_view,
            _admin_http_message,
        )
        after = {k: row[k] for k in args}
        return _admin_preview(
            ctx,
            tool,
            f"Add the event «{validated.title}» to the draft «{producer.name}» "
            "(it goes live with the page, not before)",
            bound,
            state,
            {**after, "events": count + 1},
            warning=_joined(
                _seen_warning(db, producer),
                _altered_warning(args, after),
                _no_sign_up_note(args, after),
            ),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        db.rollback()
        raise _stale_preview()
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
    saved = _event_view(out)
    return {
        "applied": True,
        "event": {"id": saved["id"], **{k: saved[k] for k in args}},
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


# ------------------------------------------------- edit or remove a product


def _draft_product(
    db: Session, producer_id: uuid.UUID, arguments: dict[str, Any]
) -> Any:
    product_id = _row_uuid(arguments.get("product_id"), "product_id")
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.producer_id == producer_id)
        .first()
    )
    if product is None:
        db.rollback()
        raise ToolInputError("No product with that id on this draft")
    return product


def _product_state(product: Any) -> dict[str, Any]:
    """The whole product as the token binds it: products have no last-change
    column, so an edit of any field since the preview makes it stale."""
    return _product_view(product)


def admin_update_draft_product(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", "product_id", *DRAFT_PRODUCT_ARGS})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    data = _product_data(
        {k: arguments[k] for k in DRAFT_PRODUCT_ARGS if k in arguments}, []
    )
    if not data:
        raise ToolInputError("Nothing to change: give at least one field")
    tool = "admin_update_draft_product"
    db: Session = ctx.db
    producer = _business_draft(db, producer_id, lock=confirm)
    product = _draft_product(db, producer_id, arguments)
    if confirm:
        db.refresh(product, with_for_update=True)
    _mirror_single_price(product, data)
    validated: ProductUpdate = _page_validated(ProductUpdate, data)
    payload = validated.model_dump(exclude_unset=True)
    args = {"product_id": str(product.id), **_product_args(payload)}
    keys = [k for k in args if k != "product_id"]
    current = _product_state(product)
    before = {k: current.get(k) for k in keys}
    bound = {"business_id": str(producer_id), **args}

    def change(_tasks: Any) -> Any:
        apply_product_update(product, payload)
        db.flush()
        return product

    if not confirm:
        after = dry_run(db, change, _product_state, _admin_http_message)
        sent = {k: args[k] for k in keys}
        return _admin_preview(
            ctx,
            tool,
            f"Change the product «{product.name}» on the draft «{producer.name}»: "
            + ", ".join(keys),
            bound,
            before,
            {k: after.get(k) for k in keys},
            bound=current,
            warning=_joined(
                _seen_warning(db, producer),
                _altered_warning(sent, after),
                product_warning(producer, payload, product),
            ),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, current, token):
        db.rollback()
        raise _stale_preview()

    def save(_tasks: Any) -> Any:
        apply_product_update(product, payload)
        db.commit()
        db.refresh(product)
        return product

    saved = _apply_write(ctx, token, tool, ("product", product.id), save)
    after = _product_state(saved)
    return {
        "applied": True,
        "product": {"id": str(saved.id), **{k: after.get(k) for k in keys}},
        **_draft_links(producer),
    }


def admin_remove_draft_product(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", "product_id"})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    tool = "admin_remove_draft_product"
    db: Session = ctx.db
    producer = _business_draft(db, producer_id, lock=confirm)
    product = _draft_product(db, producer_id, arguments)
    state = _product_state(product)
    bound = {"business_id": str(producer_id), "product_id": str(product.id)}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Remove the product «{product.name}» from the draft «{producer.name}» "
            "(its photo is deleted too; this cannot be undone)",
            bound,
            {k: state[k] for k in ("id", *DRAFT_PRODUCT_ARGS)},
            None,
            bound=state,
            warning=_seen_warning(db, producer),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        db.rollback()
        raise _stale_preview()
    product_id = product.id
    _apply_write(
        ctx,
        token,
        tool,
        ("product", product_id),
        lambda _tasks: remove_admin_product(db, producer_id, product_id),
    )
    return {
        "applied": True,
        "removed_product_id": str(product_id),
        **_draft_links(producer),
    }


# --------------------------------------------------- edit or remove an event


def _draft_event(db: Session, producer_id: uuid.UUID, arguments: dict[str, Any]) -> Any:
    event_id = _row_uuid(arguments.get("event_id"), "event_id")
    event = (
        db.query(Event)
        .filter(Event.id == event_id, Event.producer_id == producer_id)
        .first()
    )
    if event is None:
        db.rollback()
        raise ToolInputError("No event with that id on this draft")
    return event


def _event_view(event: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"id": str(event.id)}
    for key in EVENT_ARGS:
        value = getattr(event, key)
        out[key] = value.isoformat() if hasattr(value, "isoformat") else value
    return out


def _event_changes(arguments: dict[str, Any]) -> dict[str, Any]:
    data = {k: arguments[k] for k in EVENT_ARGS if k in arguments}
    if not data:
        raise ToolInputError("Nothing to change: give at least one field")
    if "category" in data and data["category"] not in EVENT_CATEGORY_KEYS:
        raise ToolInputError(
            "category must be one of: " + ", ".join(sorted(EVENT_CATEGORY_KEYS))
        )
    if "registration_method" in data and data["registration_method"] not in _METHODS:
        raise ToolInputError(
            "registration_method must be one of: " + ", ".join(_METHODS)
        )
    if data.get("price_on_request") and data.get("price"):
        raise ToolInputError("Give a price or price_on_request, not both")
    return data


def admin_update_draft_event(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", "event_id", *EVENT_ARGS})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    data = _event_changes(arguments)
    validated: EventUpdate = _page_validated(EventUpdate, data)
    changes = validated.model_dump(exclude_unset=True)
    tool = "admin_update_draft_event"
    db: Session = ctx.db
    producer = _draft_for_update(db, producer_id, lock=confirm)
    event = _draft_event(db, producer_id, arguments)
    if confirm:
        db.refresh(event, with_for_update=True)
    past = past_date_problem(
        changes.get("event_date", event.event_date),
        event.event_date,
        at=changes.get("event_time", event.event_time),
        old_at=event.event_time,
    )
    if past:
        raise ToolInputError(past)
    args = {
        "event_id": str(event.id),
        **{
            k: (v.isoformat() if hasattr(v, "isoformat") else v)
            for k, v in changes.items()
        },
    }
    keys = [k for k in args if k != "event_id"]
    current = _event_view(event)
    bound = {"business_id": str(producer_id), **args}
    user = ctx.session.user
    if not confirm:
        row = dry_run(
            db,
            lambda tasks: update_event_row(
                db, event, validated, actor=user, background_tasks=tasks, dry_run=True
            ),
            _event_view,
            _admin_http_message,
        )
        # Not only what was sent: «none» as the sign-up also clears a stored
        # cap and link, and the admin sees that before she confirms.
        shown = [k for k in EVENT_ARGS if k in keys or row[k] != current[k]]
        sent = {k: args[k] for k in keys}
        return _admin_preview(
            ctx,
            tool,
            f"Change the event «{event.title}» on the draft «{producer.name}»: "
            + ", ".join(shown),
            bound,
            {k: current.get(k) for k in shown},
            {k: row[k] for k in shown},
            bound=current,
            warning=_joined(
                _seen_warning(db, producer),
                _altered_warning(sent, row),
                _no_sign_up_note(sent, row),
            ),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, current, token):
        db.rollback()
        raise _stale_preview()
    _apply_write(
        ctx,
        token,
        tool,
        ("event", event.id),
        lambda tasks: update_event_row(
            db, event, validated, actor=user, background_tasks=tasks
        ),
    )
    after = _event_view(db.query(Event).filter(Event.id == event.id).one())
    return {
        "applied": True,
        "event": {"id": after["id"], **{k: after.get(k) for k in keys}},
        **_draft_links(producer),
    }


def admin_remove_draft_event(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", "event_id"})
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    tool = "admin_remove_draft_event"
    db: Session = ctx.db
    producer = _draft_for_update(db, producer_id, lock=confirm)
    event = _draft_event(db, producer_id, arguments)
    if confirm:
        db.refresh(event, with_for_update=True)
    state = _event_view(event)
    bound = {"business_id": str(producer_id), "event_id": str(event.id)}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Remove the event «{event.title}» from the draft «{producer.name}» "
            "(this cannot be undone)",
            bound,
            state,
            None,
            warning=_seen_warning(db, producer),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        db.rollback()
        raise _stale_preview()
    event_id = event.id
    _apply_write(
        ctx,
        token,
        tool,
        ("event", event_id),
        lambda tasks: delete_event_row(db, event, tasks),
    )
    return {
        "applied": True,
        "removed_event_id": str(event_id),
        **_draft_links(producer),
    }


# ------------------------------------------------- logo and gallery by link

_MAX_NEW_IMAGES = 5
# Under db_bulkhead.MCP_DEADLINE_SECONDS (20), with room for the save itself.
PICTURES_WITHIN_S = 12.0
_COPIED = "1/30minutes"
_COPIED_NAMESPACE = "mcp-admin-picture"


def _image_link(value: Any, name: str) -> str:
    """An https link to a picture on the web. The server never opens it:
    the image store (Cloudinary) fetches it on the confirm."""
    if not isinstance(value, str):
        raise ToolInputError(f"{name} must be a link")
    try:
        url = _image_url_validator(value)
    except ValueError as exc:
        raise ToolInputError(f"{name}: {exc}") from None
    if not url or not url.lower().startswith("https://"):
        raise ToolInputError(f"{name} must be an https:// link")
    return url


def _link_list(arguments: dict[str, Any], name: str, cap: int) -> list[str]:
    value = arguments.get(name)
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > cap:
        raise ToolInputError(f"{name} must be a list of at most {cap} links")
    out: list[str] = []
    for item in value:
        url = _image_link(item, name)
        if url in out:
            raise ToolInputError(f"{name}: the same link twice")
        out.append(url)
    return out


def _store_remote_image(url: str, user: Any) -> str:
    """Copy the picture at `url` into the admin's own image folder, the way
    her upload is stored (routers/upload.store_in_own_folder). Cloudinary
    fetches the link, not this server."""
    if not settings.cloudinary_cloud_name:
        raise HTTPException(422, "Image storage is not set up on this server")
    try:
        return store_in_own_folder(url, user)
    except Exception:  # noqa: BLE001 — the store's text stays in the log
        logger.warning("admin MCP image copy failed", exc_info=True)
        raise HTTPException(
            422,
            f"Could not copy the image at {url}: check that the link opens a "
            "picture (not a page) and try again",
        ) from None


def _drop_stored(urls: list[str], db: Session, producer_id: uuid.UUID) -> None:
    """Delete the copies a refused save made. A save can fail after its own
    commit (the work admin_update_producer_row does after it): a copy the
    page now holds is kept."""
    from app.cloudinary_utils import destroy_image
    from app.models import Producer

    db.rollback()
    row = db.query(Producer).filter(Producer.id == producer_id).first()
    held: set[str | None] = {*(row.images or []), row.logo_url} if row else set()
    for url in urls:
        if url in held:
            continue
        destroy_image(url, context="admin MCP images (save refused)", db=db)


def _image_args(
    arguments: dict[str, Any],
) -> tuple[str | None, list[str], list[str], dict[str, Any]]:
    logo = (
        _image_link(arguments["logo_url"], "logo_url")
        if "logo_url" in arguments
        else None
    )
    add = _link_list(arguments, "add_image_urls", _MAX_NEW_IMAGES)
    remove = _link_list(arguments, "remove_image_urls", MAX_GALLERY_IMAGES)
    if logo is None and not add and not remove:
        raise ToolInputError("Nothing to change: give logo_url or image links")
    args: dict[str, Any] = {"business_id": str(_business_id(arguments))}
    if logo is not None:
        args["logo_url"] = logo
    if add:
        args["add_image_urls"] = add
    if remove:
        args["remove_image_urls"] = remove
    return logo, add, remove, args


def _kept_images(
    db: Session, images: list[str], add: list[str], remove: list[str]
) -> list[str]:
    """The gallery after the removals, checked against the page's cap."""
    missing = [u for u in remove if u not in images]
    if missing:
        db.rollback()
        raise ToolInputError(
            f"Not a picture of this draft: {missing[0]}. Use the links "
            "admin_get_business returns."
        )
    kept = [u for u in images if u not in remove]
    if len(kept) + len(add) > MAX_GALLERY_IMAGES:
        db.rollback()
        raise ToolInputError(
            f"A page holds at most {MAX_GALLERY_IMAGES} pictures; it has "
            f"{len(kept)} after the removals"
        )
    return kept


def _store_pictures(
    logo: str | None, add: list[str], user: Any, stored: list[str]
) -> str | None:
    """Copy the pictures in and return the new logo. Each copy is listed in
    `stored`, so a failure half-way can still drop it.

    All at once and within PICTURES_WITHIN_S: one after the other, five slow
    pictures passed the MCP deadline (db_bulkhead.MCP_DEADLINE_SECONDS). The
    app was told the site is busy while the save went on, and its retry added
    every picture a second time."""
    owner = SimpleNamespace(id=user.id)  # the threads never touch the session
    links = ([logo] if logo else []) + add
    pool = ThreadPoolExecutor(max_workers=max(1, len(links)))
    copies = [pool.submit(_store_remote_image, url, owner) for url in links]
    pool.shutdown(wait=False)
    done, late = wait(copies, timeout=PICTURES_WITHIN_S)
    for copy in late:
        copy.add_done_callback(_drop_late_copy)
    stored.extend(c.result() for c in copies if c in done and not c.exception())
    if late:
        raise HTTPException(
            422,
            "Copying the pictures took too long, so nothing was saved. Try "
            "again with fewer links in one call",
        )
    for copy in copies:
        copy.result()  # the first refusal, in the order the links were given
    return stored[0] if logo else None


def _drop_late_copy(copy: Future[str]) -> None:
    """A copy that finished after the save was refused: no page holds it."""
    from app.cloudinary_utils import destroy_image

    if copy.cancelled() or copy.exception() is not None:
        return
    # Runs in the copy's own thread, so never on the request's session.
    db = SessionLocal()
    try:
        destroy_image(copy.result(), context="admin MCP images (too late)", db=db)
    finally:
        db.close()


def _picture_key(producer_id: uuid.UUID, url: str) -> str:
    return f"{producer_id}:{hashlib.sha256(url.encode()).hexdigest()}"


def _copied_warning(producer_id: uuid.UUID, add: list[str]) -> str | None:
    """A link already added to this draft in the last half hour: the answer
    of that call may have been lost, and adding it again shows it twice."""
    again = []
    for url in add:
        try:
            fresh = limiter._limiter.test(
                parse_limit(_COPIED), _COPIED_NAMESPACE, _picture_key(producer_id, url)
            )
        except Exception:  # noqa: BLE001 — a warning, never a refusal
            logger.warning("admin MCP copied-pictures store unavailable")
            return None
        if not fresh:
            again.append(url)
    if not again:
        return None
    return (
        "Already added to this draft in the last 30 minutes: "
        + ", ".join(again)
        + ". Adding them again shows the same picture twice. Check the pictures "
        "in `before` first."
    )


def _picture_change(args: dict[str, Any], remove: list[str]) -> str:
    fields = ", ".join(k for k in args if k != "business_id")
    return fields + (" (removed pictures are deleted for good)" if remove else "")


def admin_set_draft_images(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """Set the logo and add or remove gallery pictures of a draft, from links
    to pictures on the web (a shop, an Instagram post's image)."""
    _require_write_scope(ctx)
    _known_page_args(
        arguments, {"business_id", "logo_url", "add_image_urls", "remove_image_urls"}
    )
    confirm = _confirm_flag(arguments)
    producer_id = _business_id(arguments)
    logo, add, remove, args = _image_args(arguments)
    tool = "admin_set_draft_images"
    db: Session = ctx.db
    producer = _draft_for_update(db, producer_id, lock=confirm)
    stored_images: Any = producer.images or []
    images = [str(u) for u in stored_images]
    kept = _kept_images(db, images, add, remove)
    before = {"logo_url": producer.logo_url, "images": images}
    state = {**before, "updated_at": _version(producer)}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Change the pictures of the draft «{producer.name}»: "
            + _picture_change(args, remove),
            args,
            before,
            {
                "logo_url": logo or producer.logo_url,
                "images": kept + [f"(copy of) {u}" for u in add],
            },
            bound=state,
            warning=_joined(
                _seen_warning(db, producer), _copied_warning(producer_id, add)
            ),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, args, state, token):
        db.rollback()
        raise _stale_preview()
    user = ctx.session.user
    stored: list[str] = []

    def save(tasks: Any) -> Any:
        new_logo = _store_pictures(logo, add, user, stored)
        update: dict[str, Any] = {}
        if new_logo:
            update["logo_url"] = new_logo
        if add or remove:
            update["images"] = kept + stored[1 if new_logo else 0 :]
        try:
            data = _page_validated(ProducerAdminUpdate, update)
        except ToolInputError as exc:
            raise HTTPException(422, str(exc)) from None
        return admin_update_producer_row(db, producer_id, data, tasks)

    try:
        saved = _apply_write(ctx, token, tool, ("producer", producer_id), save)
    except ToolInputError:
        _drop_stored(stored, db, producer_id)
        raise
    for url in add:
        _hit(_COPIED, _COPIED_NAMESPACE, _picture_key(producer_id, url), "copied")
    return {
        "applied": True,
        "business_id": str(producer_id),
        "logo_url": saved.logo_url,
        "images": list(saved.images or []),
        **_draft_links(saved),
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
    "category": {"type": "string", "enum": sorted(EVENT_CATEGORY_KEYS)},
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


def _tool(  # noqa: PLR0913 — one tool's whole schema
    name: str,
    title: str,
    description: str,
    props: dict[str, Any],
    required: list[str],
    *,
    destructive: bool = False,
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
        "annotations": {**_WRITE, "destructiveHint": destructive},
    }


_LINK = {
    "type": "string",
    "maxLength": 500,
    "description": "An https:// link to a picture.",
}
_IMAGE_PROPS: dict[str, Any] = {
    "logo_url": {
        **_LINK,
        "description": "An https:// link to the logo picture; it replaces the logo.",
    },
    "add_image_urls": {
        "type": "array",
        "maxItems": _MAX_NEW_IMAGES,
        "items": _LINK,
        "description": "Links to pictures to add to the gallery (copied into the site's storage).",
    },
    "remove_image_urls": {
        "type": "array",
        "maxItems": MAX_GALLERY_IMAGES,
        "items": {"type": "string", "maxLength": 500},
        "description": "Gallery pictures to delete, as admin_get_business lists them.",
    },
}


SECTION_TOOLS: list[dict[str, Any]] = [
    _tool(
        "admin_update_draft_order_settings",
        "Draft page: hours, payment and delivery",
        "Set a draft page's order hours per weekday, special dates, payment, "
        "delivery fee / free-delivery threshold / minimum order, days ahead to "
        "order, opening hours text and delivery cities. order_window, special_hours and "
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
        "admin_update_draft_product",
        "Draft page: edit a product",
        "Change a product's name, description or price on a draft page.",
        {"product_id": _UUID, **_PRODUCT_PROPS},
        ["product_id"],
    ),
    _tool(
        "admin_remove_draft_product",
        "Draft page: remove a product",
        "Remove a product, and its photo, from a draft page.",
        {"product_id": _UUID},
        ["product_id"],
        destructive=True,
    ),
    _tool(
        "admin_update_draft_event",
        "Draft page: edit an event",
        "Change an event on a draft page.",
        {"event_id": _UUID, **_EVENT_PROPS},
        ["event_id"],
    ),
    _tool(
        "admin_remove_draft_event",
        "Draft page: remove an event",
        "Remove an event from a draft page.",
        {"event_id": _UUID},
        ["event_id"],
        destructive=True,
    ),
    _tool(
        "admin_set_draft_images",
        "Draft page: logo and pictures from links",
        "Set the logo and add or remove gallery pictures of a draft page, from "
        "links to pictures on the web (a shop's site, a post's image). The "
        "pictures are copied into the site's own storage; removed ones are "
        "deleted.",
        _IMAGE_PROPS,
        [],
        destructive=True,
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
    "admin_update_draft_product": admin_update_draft_product,
    "admin_remove_draft_product": admin_remove_draft_product,
    "admin_update_draft_event": admin_update_draft_event,
    "admin_remove_draft_event": admin_remove_draft_event,
    "admin_set_draft_images": admin_set_draft_images,
}

__all__ = ["SECTION_HANDLERS", "SECTION_TOOLS"]
