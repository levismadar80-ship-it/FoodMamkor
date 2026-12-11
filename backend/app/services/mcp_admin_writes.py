"""
Module:   mcp_admin_writes
Purpose:  The write tools of the admin MCP server (chunk 3a): outreach leads
          (add, update, a prefill link) and DRAFT business pages (create a
          draft, edit a draft). Every one is a preview first, then a confirm
          that carries the preview's token.
Touches:  outreach_leads, producers (status 'draft' only), through the same
          functions the /admin pages call (routers/admin_outreach.py,
          services/admin_producer_writes.py), so the same validation and
          duplicate checks run · admin_audit_log (one row per applied write,
          services/admin_audit.write) · the rate-limit store (a write budget
          per connection, spent tokens).
Does NOT: check the token, the role or the passkey (oauth_server, before any
          tool), publish or approve a business, touch a business that is not
          a draft, delete anything, send any email or message, or set the
          consent tick, a kashrut or verified mark, a recommendation, the
          status or the licence fields.
Related:  services/mcp_admin_tools.py (the read tools and the server) ·
          services/mcp_owner_page_writes.py (the owner's preview/confirm,
          whose helpers this reuses) · services/mcp_confirm_token.py ·
          docs/MCP.md «The admin server».
History:  admin MCP chunk 3a (11/12/2026, refs MEH-2109).

The token binds the connection, the tool, the exact arguments and the row as
it stood at the preview. A confirm runs only if nothing changed in between
(read under a row lock), so an app cannot apply what was not previewed, and a
token is spent once used.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Callable

from fastapi import BackgroundTasks, HTTPException
from limits import parse as parse_limit
from sqlalchemy.orm import Session

from app.models import Producer
from app.models.admin_ops import OutreachLead
from app.rate_limit import limiter
from app.routers.admin_outreach import (
    PREFILL_TTL_DAYS,
    VALID_STATUSES,
    create_lead,
    mint_prefill_token,
    update_lead,
)
from app.schemas.producer import ProducerAdminCreate, ProducerAdminUpdate
from app.schemas.recipes_outreach import OutreachLeadCreate, OutreachLeadUpdate
from app.services import admin_audit
from app.services import mcp_confirm_token as confirm_token
from app.services.admin_producer_writes import (
    admin_create_producer_row,
    admin_update_producer_row,
)
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page_writes import (
    _confirm_flag,
    _http_message,
    _known_page_args,
    _page_validated,
    _run_after_commit,
    _spend_token,
    _token_unspent,
)

logger = logging.getLogger(__name__)

WRITE_SCOPE = "admin:write"
_PURPOSE = b"mcp-admin-write-confirm:"
# One budget for every applied write of one admin connection.
WRITE_BUDGET = "60/hour"
_BUDGET_NAMESPACE = "mcp-admin-write"

LEAD_WRITE_FIELDS = (
    "name",
    "phone",
    "instagram",
    "website",
    "city",
    "category",
    "notes",
)

# What an app may set on a draft page. Left out on purpose, and refused by
# name: status, consent and publish (hers), kosher / kashrut_dairy and the
# licence fields (the kashrut and verified marks are hers), is_recommended /
# recommended_note / in_season_until (editorial judgement), images, logo and
# owner photo (chunk 3b, by URL through the upload checks), categories and
# delivery rows (chunk 3b).
DRAFT_FIELDS = (
    "name",
    "contact_name",
    "description",
    "short_description",
    "owner_bio",
    "city",
    "address",
    "phone",
    "secondary_phone",
    "secondary_phone_label",
    "instagram",
    "website",
    "facebook",
    "contact_email",
    "primary_contact_method",
    "whatsapp_group",
    "external_order_form",
    "slug",
    "opening_hours",
    "price_range",
    "has_delivery",
    "offers_delivery",
    "has_physical_location",
    "by_arrangement",
    "delivery_nationwide",
    "admin_notes",
)
DRAFT_CREATE_FIELDS = tuple(f for f in DRAFT_FIELDS if f != "admin_notes")


# ---------------------------------------------------------------- helpers


def _require_write_scope(ctx: Any) -> None:
    if not ctx.session.has_scope(WRITE_SCOPE):
        raise ToolInputError(
            f"This connection was not given '{WRITE_SCOPE}'. Ask the admin to "
            "connect again and allow changes."
        )


def _row_uuid(value: Any, name: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise ToolInputError(f"{name} must be a UUID") from None


def _fields(arguments: dict[str, Any], allowed: tuple[str, ...]) -> dict[str, Any]:
    return {k: arguments[k] for k in allowed if k in arguments}


def _budget_ok(grant_id: Any) -> bool:
    try:
        item = parse_limit(WRITE_BUDGET)
        return bool(limiter._limiter.test(item, _BUDGET_NAMESPACE, str(grant_id)))
    except Exception as e:  # noqa: BLE001 — best-effort ceiling, logged
        logger.warning("admin MCP write budget unavailable: %s", e)
        return True


def _spend_budget(grant_id: Any) -> None:
    try:
        limiter._limiter.hit(
            parse_limit(WRITE_BUDGET), _BUDGET_NAMESPACE, str(grant_id)
        )
    except Exception as e:  # noqa: BLE001 — best-effort ceiling, logged
        logger.warning("admin MCP write budget unavailable: %s", e)


def _write_token(ctx: Any, tool: str, args: dict[str, Any], before: Any) -> str:
    return confirm_token.issue(_PURPOSE, ctx.session.grant.id, [tool, args, before])


def _write_token_ok(
    ctx: Any, tool: str, args: dict[str, Any], before: Any, token: Any
) -> bool:
    return confirm_token.valid(
        _PURPOSE, ctx.session.grant.id, [tool, args, before], token
    ) and _token_unspent(str(token))


def _admin_preview(  # noqa: PLR0913 — a preview's whole shape
    ctx: Any,
    tool: str,
    action: str,
    args: dict[str, Any],
    before: Any,
    after: Any,
) -> dict[str, Any]:
    return {
        "preview": True,
        "applied": False,
        "action": action,
        "will_apply": args,
        "before": before,
        "after": after,
        "confirm_token": _write_token(ctx, tool, args, before),
        "next_step": (
            "Nothing was saved. Check that this is what the admin asked for. "
            "To apply it, call this tool again with the same arguments, "
            "confirm=true and this confirm_token (good for 15 minutes, once)."
        ),
    }


def _stale_preview() -> ToolInputError:
    return ToolInputError(
        "This confirmation does not match a current preview (the row "
        "changed, the arguments differ, it was already used, or it is older "
        "than 15 minutes). Call again without confirm to get a new preview."
    )


def _audit(ctx: Any, tool: str, target_type: str, target_id: Any) -> None:
    """One admin_audit_log row per applied write, like a write on /admin."""
    admin_audit.write(
        {
            "actor_id": ctx.session.user.id,
            "action": f"MCP {tool}"[:160],
            "target_type": target_type,
            "target_id": str(target_id) if target_id else None,
            "ip": None,
        },
        {"via": "mcp-admin"},
    )


def _apply_write(
    ctx: Any,
    token: Any,
    tool: str,
    target_type: str,
    save: Callable[[BackgroundTasks], Any],
) -> Any:
    """Run one /admin save, its errors as tool errors, then its tasks, the
    audit row and the budget."""
    db: Session = ctx.db
    grant_id = ctx.session.grant.id
    if not _budget_ok(grant_id):
        db.rollback()
        raise ToolInputError(
            "Too many changes from this connection in the last hour. Try again later."
        )
    tasks = BackgroundTasks()
    try:
        result = save(tasks)
    except HTTPException as exc:
        db.rollback()
        raise ToolInputError(_http_message(exc)) from None
    except Exception:
        db.rollback()
        logger.exception("admin MCP write failed: %s", tool)
        raise ToolInputError(
            "The change may not have been saved. Read the row again before "
            "trying again."
        ) from None
    _spend_budget(grant_id)
    _spend_token(str(token))
    _audit(ctx, tool, target_type, getattr(result, "id", None))
    _run_after_commit(tasks)
    return result


def _lead_view(lead: OutreachLead) -> dict[str, Any]:
    return {
        "id": str(lead.id),
        "name": lead.name,
        "status": lead.status,
        "city": lead.city,
        "category": lead.category,
        "phone": lead.phone,
        "instagram": lead.instagram,
        "website": lead.website,
        "notes": lead.notes,
    }


def _lead_for_update(db: Session, lead_id: uuid.UUID, *, lock: bool) -> OutreachLead:
    query = db.query(OutreachLead).filter(OutreachLead.id == lead_id)
    if lock:
        query = query.with_for_update()
    lead = query.first()
    if lead is None:
        raise ToolInputError("No lead with this id")
    return lead


def _draft_view(p: Producer, keys: tuple[str, ...]) -> dict[str, Any]:
    view: dict[str, Any] = {"id": str(p.id), "status": p.status}
    for key in keys:
        value = getattr(p, key, None)
        view[key] = (
            value
            if value is None or isinstance(value, (str, int, float, bool, dict, list))
            else str(value)
        )
    return view


def _draft_for_update(db: Session, producer_id: uuid.UUID, *, lock: bool) -> Producer:
    query = db.query(Producer).filter(Producer.id == producer_id)
    if lock:
        query = query.with_for_update()
    producer = query.first()
    if producer is None:
        raise ToolInputError("No business with this id")
    if producer.status != "draft":
        raise ToolInputError(
            "Only a draft page can be changed from here. This business is "
            f"'{producer.status}': the admin edits it on /admin."
        )
    return producer


def _draft_links(p: Producer) -> dict[str, Any]:
    return {"admin_edit_url": site_url(f"he/admin/producers/{p.id}/edit")}


# ------------------------------------------------------------------- leads


def admin_create_lead(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, set(LEAD_WRITE_FIELDS))
    confirm = _confirm_flag(arguments)
    args = _fields(arguments, LEAD_WRITE_FIELDS)
    data = _page_validated(OutreachLeadCreate, args)
    tool = "admin_create_lead"
    if not confirm:
        return _admin_preview(ctx, tool, "Add an outreach lead", args, None, args)
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, args, None, token):
        raise _stale_preview()
    lead = _apply_write(
        ctx,
        token,
        tool,
        "lead",
        lambda _tasks: create_lead(data=data, _=ctx.session.user, db=ctx.db),
    )
    return {"applied": True, "lead": _lead_view(lead)}


def admin_update_lead(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    allowed = (*LEAD_WRITE_FIELDS, "status")
    _known_page_args(arguments, {"lead_id", *allowed})
    confirm = _confirm_flag(arguments)
    lead_id = _row_uuid(arguments.get("lead_id"), "lead_id")
    args = _fields(arguments, allowed)
    if not args:
        raise ToolInputError("Nothing to change: give at least one field")
    if "status" in args and args["status"] not in VALID_STATUSES:
        raise ToolInputError(
            f"status must be one of: {', '.join(sorted(VALID_STATUSES))}"
        )
    data = _page_validated(OutreachLeadUpdate, args)
    tool = "admin_update_lead"
    lead = _lead_for_update(ctx.db, lead_id, lock=confirm)
    before = {k: getattr(lead, k) for k in args}
    bound = {"lead_id": str(lead_id), **args}
    if not confirm:
        return _admin_preview(
            ctx, tool, f"Update lead «{lead.name}»", bound, before, args
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, before, token):
        ctx.db.rollback()
        raise _stale_preview()
    saved = _apply_write(
        ctx,
        token,
        tool,
        "lead",
        lambda _tasks: update_lead(
            lead_id=lead_id, data=data, _=ctx.session.user, db=ctx.db
        ),
    )
    return {"applied": True, "lead": _lead_view(saved)}


def admin_create_prefill_link(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """A new prefill link for a lead (an old one stops working)."""
    _require_write_scope(ctx)
    _known_page_args(arguments, {"lead_id"})
    confirm = _confirm_flag(arguments)
    lead_id = _row_uuid(arguments.get("lead_id"), "lead_id")
    tool = "admin_create_prefill_link"
    lead = _lead_for_update(ctx.db, lead_id, lock=confirm)
    before = {"has_prefill_link": bool(lead.prefill_token)}
    bound = {"lead_id": str(lead_id)}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Make a new prefill link for «{lead.name}» "
            f"(valid {PREFILL_TTL_DAYS} days; an older link stops working)",
            bound,
            before,
            {"has_prefill_link": True},
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, before, token):
        ctx.db.rollback()
        raise _stale_preview()
    saved = _apply_write(
        ctx,
        token,
        tool,
        "lead",
        lambda _tasks: mint_prefill_token(
            lead_id=lead_id, _=ctx.session.user, db=ctx.db
        ),
    )
    expires = saved.prefill_token_expires_at
    return {
        "applied": True,
        "lead_id": str(saved.id),
        "prefill_url": site_url(f"register/producer?prefill={saved.prefill_token}"),
        "expires_at": expires.isoformat() if expires else None,
    }


# ------------------------------------------------------------ draft pages


def admin_create_draft_business(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """A new DRAFT page (not public; the owner claims it, Sapir publishes)."""
    _require_write_scope(ctx)
    _known_page_args(arguments, set(DRAFT_CREATE_FIELDS))
    confirm = _confirm_flag(arguments)
    args = _fields(arguments, DRAFT_CREATE_FIELDS)
    if not args.get("name"):
        raise ToolInputError("name is required")
    data = _page_validated(ProducerAdminCreate, {**args, "as_draft": True})
    tool = "admin_create_draft_business"
    if not confirm:
        return _admin_preview(
            ctx, tool, "Create a draft business page (not public)", args, None, args
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, args, None, token):
        raise _stale_preview()
    producer = _apply_write(
        ctx,
        token,
        tool,
        "producer",
        lambda tasks: admin_create_producer_row(ctx.db, data, tasks),
    )
    if producer.status != "draft":  # as_draft is forced above; never publish from here
        logger.error("admin MCP created a non-draft producer %s", producer.id)
    return {
        "applied": True,
        "business": _draft_view(producer, ("name", "city", "slug")),
        **_draft_links(producer),
    }


def admin_update_draft_business(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, {"business_id", *DRAFT_FIELDS})
    confirm = _confirm_flag(arguments)
    producer_id = _row_uuid(arguments.get("business_id"), "business_id")
    args = _fields(arguments, DRAFT_FIELDS)
    if not args:
        raise ToolInputError("Nothing to change: give at least one field")
    data = _page_validated(ProducerAdminUpdate, args)
    tool = "admin_update_draft_business"
    producer = _draft_for_update(ctx.db, producer_id, lock=confirm)
    keys = tuple(args)
    before = _draft_view(producer, keys)
    bound = {"business_id": str(producer_id), **args}
    if not confirm:
        return _admin_preview(
            ctx, tool, f"Edit the draft «{producer.name}»", bound, before, args
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, before, token):
        ctx.db.rollback()
        raise _stale_preview()
    saved = _apply_write(
        ctx,
        token,
        tool,
        "producer",
        lambda tasks: admin_update_producer_row(ctx.db, producer_id, data, tasks),
    )
    return {
        "applied": True,
        "business": _draft_view(saved, keys),
        **_draft_links(saved),
    }


# ------------------------------------------------------------ tool schemas

_WRITE = {
    "readOnlyHint": False,
    "destructiveHint": False,
    "openWorldHint": False,
    "idempotentHint": False,
}
_CONFIRM_PROPS: dict[str, Any] = {
    "confirm": {
        "type": "boolean",
        "default": False,
        "description": "false (default): a preview, nothing saved. true: apply the preview.",
    },
    "confirm_token": {
        "type": "string",
        "maxLength": confirm_token.TOKEN_MAX,
        "description": "The token from the preview, with confirm=true.",
    },
}
_TEXT = {"type": "string", "maxLength": 2000}
_SHORT = {"type": "string", "maxLength": 200}
_UUID = {"type": "string", "format": "uuid", "maxLength": 36}


def _lead_props() -> dict[str, Any]:
    return {
        "name": _SHORT,
        "phone": {"type": "string", "maxLength": 30},
        "instagram": {"type": "string", "maxLength": 100},
        "website": _SHORT,
        "city": {"type": "string", "maxLength": 100},
        "category": {"type": "string", "maxLength": 100},
        "notes": _TEXT,
    }


def _draft_props() -> dict[str, Any]:
    props: dict[str, Any] = {key: _SHORT for key in DRAFT_FIELDS}
    for key in ("description", "owner_bio", "admin_notes", "short_description"):
        props[key] = _TEXT
    for key in (
        "has_delivery",
        "offers_delivery",
        "has_physical_location",
        "by_arrangement",
        "delivery_nationwide",
    ):
        props[key] = {"type": "boolean"}
    props["opening_hours"] = {
        "type": "object",
        "description": "Same shape as on the admin edit page.",
    }
    return props


_PREVIEW_NOTE = (
    " Without confirm it only returns a preview and a confirm_token; call it "
    "again with confirm=true and the token to apply it."
)

WRITE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "admin_create_lead",
        "title": "Add an outreach lead",
        "description": "Add a business to the outreach leads list." + _PREVIEW_NOTE,
        "inputSchema": {
            "type": "object",
            "properties": {**_lead_props(), **_CONFIRM_PROPS},
            "required": ["name"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "admin_update_lead",
        "title": "Update an outreach lead",
        "description": (
            "Change a lead's details or status (statuses as search_leads shows them)."
            + _PREVIEW_NOTE
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "lead_id": _UUID,
                **_lead_props(),
                "status": {"type": "string", "enum": sorted(VALID_STATUSES)},
                **_CONFIRM_PROPS,
            },
            "required": ["lead_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "admin_create_prefill_link",
        "title": "Prefill link for a lead",
        "description": (
            "A sign-up link that opens the sign-up form already filled with the "
            "lead's details. A new link replaces the lead's older one." + _PREVIEW_NOTE
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"lead_id": _UUID, **_CONFIRM_PROPS},
            "required": ["lead_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "admin_create_draft_business",
        "title": "Create a draft business page",
        "description": (
            "Create a DRAFT business page. A draft is not public: the owner "
            "claims it and the admin publishes it on /admin." + _PREVIEW_NOTE
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                **{k: v for k, v in _draft_props().items() if k in DRAFT_CREATE_FIELDS},
                **_CONFIRM_PROPS,
            },
            "required": ["name"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "admin_update_draft_business",
        "title": "Edit a draft business page",
        "description": (
            "Change the details of a business page that is still a draft. A "
            "page in any other status is refused." + _PREVIEW_NOTE
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"business_id": _UUID, **_draft_props(), **_CONFIRM_PROPS},
            "required": ["business_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

WRITE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "admin_create_lead": admin_create_lead,
    "admin_update_lead": admin_update_lead,
    "admin_create_prefill_link": admin_create_prefill_link,
    "admin_create_draft_business": admin_create_draft_business,
    "admin_update_draft_business": admin_update_draft_business,
}

__all__ = ["WRITE_HANDLERS", "WRITE_SCOPE", "WRITE_TOOLS"]
