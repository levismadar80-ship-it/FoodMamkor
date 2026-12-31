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
          in the save's own transaction, services/admin_audit.add_in_transaction) · reads
          users (a draft with an owner is refused) and share_links (the
          preview warns when the business holds a link) · the rate-limit
          store (a write budget per connection, spent tokens).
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
(read under a row lock), so an app cannot apply what was not previewed. The
token is claimed before the save (one atomic hit), so it applies once even
when two confirms arrive together.
"""

from __future__ import annotations

import logging
import uuid
from contextlib import contextmanager
from typing import Any, Callable, Iterable, Iterator

from fastapi import BackgroundTasks, HTTPException
from limits import parse as parse_limit
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.models import Producer
from app.models.admin_ops import OutreachLead
from app.models.share_links import ShareLink
from app.rate_limit import limiter
from app.routers.admin_outreach import create_lead, mint_prefill_token, update_lead
from app.services.outreach_leads import (
    PREFILL_TTL_DAYS,
    VALID_STATUSES,
    existing_lead,
    lead_values,
)
from app.routers.producer_draft_preview import _has_owner
from app.schemas.producer import ProducerAdminCreate, ProducerAdminUpdate
from app.schemas.recipes_outreach import OutreachLeadCreate, OutreachLeadUpdate
from app.services import admin_audit
from app.services import mcp_confirm_token as confirm_token
from app.services.admin_create_duplicates import MAX_SHOWN, duplicate_matches
from app.services.admin_producer_writes import (
    admin_create_producer_row,
    admin_update_producer_row,
)
from app.services.leads_sync import _iso
from app.services.mcp_confirm_token import dry_run
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page_writes import (
    _confirm_flag,
    _http_message,
    _known_page_args,
    _page_validated,
    _run_after_commit,
    _version,
)
from app.services.page_contradictions import admin_warning, page_contradictions
from app.utils.clock import israel_iso, utc_now

logger = logging.getLogger(__name__)

WRITE_SCOPE = "admin:write"
_PURPOSE = b"mcp-admin-write-confirm:"
# One budget for every applied write of one admin connection.
WRITE_BUDGET = "60/hour"
_BUDGET_NAMESPACE = "mcp-admin-write"
# A confirm token is claimed (one hit) BEFORE the save, so two confirms sent
# together cannot both apply. Longer than the token's 15 minutes.
_SPENT = "1/30minutes"
_SPENT_NAMESPACE = "mcp-admin-spent"
# Lead statuses an app may not set: 'registered' is set by the sign-up of the
# business itself, and a lead that said no is not reopened from a chat.
_LEAD_STATUS_REFUSED_TO = frozenset({"registered"})
_LEAD_STATUS_REFUSED_FROM = frozenset({"declined"})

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
# owner photo (chunk 3b, by URL through the upload checks), categories,
# opening hours and delivery rows (chunk 3b, with their own shapes).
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
    "tiktok",
    "contact_email",
    "primary_contact_method",
    "whatsapp_group",
    "external_order_form",
    "slug",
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


def _picked(arguments: dict[str, Any], allowed: tuple[str, ...]) -> dict[str, Any]:
    return {k: arguments[k] for k in allowed if k in arguments}


def _hit(limit: str, namespace: str, key: str, what: str) -> bool:
    """One atomic hit: False when the limit is already reached. The store is
    the app's rate-limit store (in memory, so it is reset by a deploy); when
    it fails the write goes on and the failure is logged."""
    try:
        return bool(limiter._limiter.hit(parse_limit(limit), namespace, key))
    except Exception as e:  # noqa: BLE001 — best-effort, logged
        logger.warning("admin MCP %s store unavailable: %s", what, e)
        return True


def _admin_budget_left(grant_id: Any) -> bool:
    try:
        item = parse_limit(WRITE_BUDGET)
        return bool(limiter._limiter.test(item, _BUDGET_NAMESPACE, str(grant_id)))
    except Exception as e:  # noqa: BLE001 — best-effort ceiling, logged
        logger.warning("admin MCP write budget unavailable: %s", e)
        return True


def _write_token(ctx: Any, tool: str, args: dict[str, Any], before: Any) -> str:
    return confirm_token.issue(_PURPOSE, ctx.session.grant.id, [tool, args, before])


def _write_token_ok(
    ctx: Any, tool: str, args: dict[str, Any], before: Any, token: Any
) -> bool:
    return confirm_token.valid(
        _PURPOSE, ctx.session.grant.id, [tool, args, before], token
    )


def _admin_preview(  # noqa: PLR0913 — a preview's whole shape
    ctx: Any,
    tool: str,
    action: str,
    args: dict[str, Any],
    before: Any,
    after: Any,
    *,
    bound: Any = None,
    warning: str | None = None,
) -> dict[str, Any]:
    """`bound` is the row state the token is tied to (defaults to `before`);
    it may hold more than is shown, e.g. the row's last-change time."""
    out: dict[str, Any] = {
        "preview": True,
        "applied": False,
        "action": action,
        "will_apply": args,
        "before": before,
        "after": after,
        "confirm_token": _write_token(
            ctx, tool, args, before if bound is None else bound
        ),
        "next_step": (
            "Nothing was saved. Check that this is what the admin asked for. "
            "To apply it, call this tool again with the same arguments, "
            "confirm=true and this confirm_token (good for 15 minutes, once)."
        ),
    }
    if warning:
        out["warning"] = warning
    return out


def _stale_preview() -> ToolInputError:
    return ToolInputError(
        "This confirmation does not match a current preview (the row "
        "changed, the arguments differ, it was already used, or it is older "
        "than 15 minutes). Call again without confirm to get a new preview."
    )


def _as_saved(data: Any, args: dict[str, Any]) -> dict[str, Any]:
    """The given fields as the schema saves them (trimmed, cleaned, cut to
    length), so the preview shows what the row will hold, not what was sent."""
    dumped = data.model_dump(mode="json")
    return {key: dumped.get(key, args[key]) for key in args}


def _would_erase(args: dict[str, Any], saved: dict[str, Any]) -> list[str]:
    """Fields given with a value the schema cannot read and turns into none."""
    return [k for k, v in args.items() if v not in (None, "") and saved.get(k) is None]


def _altered_warning(args: dict[str, Any], after: dict[str, Any]) -> str | None:
    changed = [key for key in args if after.get(key) != args[key]]
    if not changed:
        return None
    return (
        "Saved differently from what was given (see `after`): "
        + ", ".join(changed)
        + ". Show the admin the saved values."
    )


def _joined(*parts: str | None) -> str | None:
    text = " ".join(p for p in parts if p)
    return text or None


def _lead_admin_url() -> str:
    return site_url("he/admin/outreach")


def _admin_http_message(exc: HTTPException) -> str:
    """The refusal text, keeping what the admin needs to act on it: the
    existing lead or the matching businesses of a duplicate 409."""
    message = _http_message(exc)
    detail: dict[str, Any] = exc.detail if isinstance(exc.detail, dict) else {}
    if detail.get("existing_id"):
        return (
            f"{message} Existing lead id: {detail['existing_id']} "
            f"({_lead_admin_url()}). Update it with admin_update_lead."
        )
    matches = detail.get("matches") or []
    if matches:
        listed = "; ".join(
            f"{m.get('name')} (id {m.get('id')}, {m.get('status')}, "
            f"{site_url('he/admin/producers/' + str(m.get('id')) + '/edit')})"
            for m in matches
        )
        return f"{message} Matches: {listed}"
    return message


@contextmanager
def _audited(
    ctx: Any,
    tool: str,
    target_type: str,
    target_id: Any,
    created: type | None,
) -> Iterator[None]:
    """One admin_audit_log row per applied write, in the save's own session,
    so it commits with the change or not at all (services/admin_audit.add_in_transaction).

    A write that creates a row (`created` is its model) does not know the id
    before the save: the audit row joins the first flush that holds the new
    row, with its id."""
    db: Session = ctx.db
    entry = admin_audit.add_in_transaction(
        db,
        {
            "actor_id": ctx.session.user.id,
            "action": f"MCP {tool}"[:160],
            "target_type": target_type,
            "target_id": str(target_id) if target_id else None,
            "ip": None,
        },
        {"via": "mcp-admin"},
    )
    if created is None:
        yield
        return
    db.expunge(entry)

    def _join_flush(session: Session, _flush_ctx: Any, _instances: Any) -> None:
        if entry in session:
            return
        for obj in list(session.new):
            if isinstance(obj, created):
                row: Any = obj
                if row.id is None:
                    row.id = uuid.uuid4()
                entry.target_id = str(row.id)
                session.add(entry)
                return

    event.listen(db, "before_flush", _join_flush)
    try:
        yield
    finally:
        event.remove(db, "before_flush", _join_flush)


def _apply_write(  # noqa: PLR0913 — one save's whole context
    ctx: Any,
    token: Any,
    tool: str,
    target: tuple[str, Any],
    save: Callable[[BackgroundTasks], Any],
    *,
    created: type | None = None,
) -> Any:
    """Claim the token and the budget, run one /admin save with its audit row
    in the same transaction, its errors as tool errors, then its tasks.

    The token is claimed before the save, so it is spent even when the save
    is refused: a refused confirm needs a new preview."""
    db: Session = ctx.db
    grant_id = str(ctx.session.grant.id)
    if not _admin_budget_left(grant_id):
        db.rollback()
        raise ToolInputError(
            "Too many changes from this connection in the last hour. Try again later."
        )
    if not _hit(_SPENT, _SPENT_NAMESPACE, str(token), "spent-token"):
        db.rollback()
        raise _stale_preview()
    if not _hit(WRITE_BUDGET, _BUDGET_NAMESPACE, grant_id, "write budget"):
        db.rollback()
        raise ToolInputError(
            "Too many changes from this connection in the last hour. Try again later."
        )
    tasks = BackgroundTasks()
    try:
        with _audited(ctx, tool, target[0], target[1], created):
            result = save(tasks)
    except HTTPException as exc:
        db.rollback()
        raise ToolInputError(_admin_http_message(exc)) from None
    except Exception:
        db.rollback()
        logger.exception("admin MCP write failed: %s", tool)
        raise ToolInputError(
            "The change may not have been saved. Read the row again before "
            "trying again."
        ) from None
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


def _lead_state(lead: OutreachLead) -> dict[str, Any]:
    """The whole lead as the token binds it: a change to any field between
    the preview and the confirm refuses the confirm (the table has no
    last-change column, so every field is the version)."""
    expires: Any = lead.prefill_token_expires_at
    return {
        **_lead_view(lead),
        "prefill_expires_at": _iso(expires),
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


def _row_values(p: Producer, keys: Iterable[str]) -> dict[str, Any]:
    wanted = tuple(keys)
    view = _draft_view(p, wanted)
    return {key: view[key] for key in wanted}


def _draft_for_update(db: Session, producer_id: uuid.UUID, *, lock: bool) -> Producer:
    query = db.query(Producer).filter(Producer.id == producer_id)
    if lock:
        query = query.with_for_update()
    producer = query.first()
    if producer is None:
        db.rollback()
        raise ToolInputError("No business with this id")
    if producer.status != "draft":
        db.rollback()
        raise ToolInputError(
            "Only a draft page can be changed from here. This business is "
            f"'{producer.status}': the admin edits it on /admin."
        )
    if _has_owner(db, producer.id):  # type: ignore[arg-type]
        # A draft with an owner is hers: she is writing it and submits it
        # herself (routers/producer_draft_preview._ownerless_draft).
        db.rollback()
        raise ToolInputError(
            "This draft belongs to a business owner who is still writing it. "
            "Only a draft the admin built, with no owner yet, can be changed "
            "from here."
        )
    return producer


def _shared_with_business(db: Session, p: Producer) -> bool:
    """True when the business already has a link to this draft (a preview or
    a claim link still open, or a claim link was sent)."""
    if p.claim_link_sent_at is not None:
        return True
    live = (
        db.query(ShareLink.id)
        .filter(ShareLink.producer_id == p.id, ShareLink.expires_at > utc_now())
        .first()
    )
    return live is not None


def _draft_links(p: Producer) -> dict[str, Any]:
    return {"admin_edit_url": site_url(f"he/admin/producers/{p.id}/edit")}


# ------------------------------------------------------------------- leads


def admin_create_lead(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    _known_page_args(arguments, set(LEAD_WRITE_FIELDS))
    confirm = _confirm_flag(arguments)
    args = _picked(arguments, LEAD_WRITE_FIELDS)
    data = _page_validated(OutreachLeadCreate, args)
    tool = "admin_create_lead"
    if not confirm:
        saved = lead_values(data)
        after = {key: saved.get(key, args[key]) for key in args}
        duplicate = existing_lead(ctx.db, data.name, data.city)
        out = _admin_preview(
            ctx,
            tool,
            "Add an outreach lead",
            args,
            None,
            after,
            warning=_joined(
                "A lead with this name and city already exists: confirming "
                "will be refused. Update that lead with admin_update_lead."
                if duplicate
                else None,
                _altered_warning(args, after),
            ),
        )
        if duplicate is not None:
            out["duplicate_lead"] = {
                **_lead_view(duplicate),
                "admin_url": _lead_admin_url(),
            }
        return out
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, args, None, token):
        raise _stale_preview()
    lead = _apply_write(
        ctx,
        token,
        tool,
        ("lead", None),
        lambda _tasks: create_lead(data=data, _=ctx.session.user, db=ctx.db),
        created=OutreachLead,
    )
    return {"applied": True, "lead": _lead_view(lead)}


def admin_update_lead(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _require_write_scope(ctx)
    allowed = (*LEAD_WRITE_FIELDS, "status")
    _known_page_args(arguments, {"lead_id", *allowed})
    confirm = _confirm_flag(arguments)
    lead_id = _row_uuid(arguments.get("lead_id"), "lead_id")
    args = _picked(arguments, allowed)
    if not args:
        raise ToolInputError("Nothing to change: give at least one field")
    if "status" in args and args["status"] not in VALID_STATUSES:
        raise ToolInputError(
            f"status must be one of: {', '.join(sorted(VALID_STATUSES))}"
        )
    if args.get("status") in _LEAD_STATUS_REFUSED_TO:
        raise ToolInputError(
            "A lead becomes 'registered' when the business signs up itself. "
            "It is not set from here."
        )
    data = _page_validated(OutreachLeadUpdate, args)
    after = _as_saved(data, args)
    unreadable = _would_erase(args, after)
    if unreadable:
        # The lenient schema is for a new lead; here it would delete what the
        # lead already has.
        raise ToolInputError(
            f"Not a valid value for: {', '.join(unreadable)}. Nothing was "
            "changed, and what the lead holds now stays. Give a full value, or "
            "an empty one to clear it."
        )
    tool = "admin_update_lead"
    lead = _lead_for_update(ctx.db, lead_id, lock=confirm)
    if (
        "status" in args
        and lead.status in _LEAD_STATUS_REFUSED_FROM
        and args["status"] != lead.status
    ):
        ctx.db.rollback()
        raise ToolInputError(
            "This business said no. Its lead is not reopened from here; the "
            "admin does it on /admin if the business asks."
        )
    before = {k: getattr(lead, k) for k in args}
    state = _lead_state(lead)
    bound = {"lead_id": str(lead_id), **args}
    if not confirm:
        return _admin_preview(
            ctx,
            tool,
            f"Update lead «{lead.name}»",
            bound,
            before,
            after,
            bound=state,
            warning=_altered_warning(args, after),
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        ctx.db.rollback()
        raise _stale_preview()
    saved = _apply_write(
        ctx,
        token,
        tool,
        ("lead", lead_id),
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
    state = _lead_state(lead)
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
            bound=state,
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        ctx.db.rollback()
        raise _stale_preview()
    saved = _apply_write(
        ctx,
        token,
        tool,
        ("lead", lead_id),
        lambda _tasks: mint_prefill_token(
            lead_id=lead_id, _=ctx.session.user, db=ctx.db
        ),
    )
    expires = saved.prefill_token_expires_at
    return {
        "applied": True,
        "lead_id": str(saved.id),
        "prefill_url": site_url(f"register/producer?prefill={saved.prefill_token}"),
        "expires_at": israel_iso(expires),
    }


# ------------------------------------------------------------ draft pages


def admin_create_draft_business(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """A new DRAFT page (not public; the owner claims it, Sapir publishes)."""
    _require_write_scope(ctx)
    _known_page_args(arguments, set(DRAFT_CREATE_FIELDS))
    confirm = _confirm_flag(arguments)
    args = _picked(arguments, DRAFT_CREATE_FIELDS)
    if not args.get("name"):
        raise ToolInputError("name is required")
    data = _page_validated(ProducerAdminCreate, {**args, "as_draft": True})
    tool = "admin_create_draft_business"
    if not confirm:
        matches = duplicate_matches(ctx.db, data)
        after = (
            _as_saved(data, args)
            if matches  # the save refuses it, so there is no row to show
            else dry_run(
                ctx.db,
                lambda tasks: admin_create_producer_row(
                    ctx.db, data, tasks, dry_run=True
                ),
                lambda row: _row_values(row, args),
                _admin_http_message,
            )
        )
        out = _admin_preview(
            ctx,
            tool,
            "Create a draft business page (not public)",
            args,
            None,
            after,
            warning=_joined(
                "This looks like a business we already have (see "
                "`duplicates`): confirming will be refused. Open the "
                "existing page instead, or tell the admin."
                if matches
                else None,
                _altered_warning(args, after),
                admin_warning(page_contradictions(None, changes=after)),
            ),
        )
        if matches:
            out["duplicates"] = [
                {**m, "admin_edit_url": site_url(f"he/admin/producers/{m['id']}/edit")}
                for m in matches[:MAX_SHOWN]
            ]
            out["duplicates_total"] = len(matches)
        return out
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, args, None, token):
        raise _stale_preview()
    producer = _apply_write(
        ctx,
        token,
        tool,
        ("producer", None),
        lambda tasks: admin_create_producer_row(ctx.db, data, tasks),
        created=Producer,
    )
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
    args = _picked(arguments, DRAFT_FIELDS)
    if not args:
        raise ToolInputError("Nothing to change: give at least one field")
    data = _page_validated(ProducerAdminUpdate, args)
    tool = "admin_update_draft_business"
    producer = _draft_for_update(ctx.db, producer_id, lock=confirm)
    keys = tuple(args)
    before = _draft_view(producer, keys)
    # The row's last-change time joins the bound state: an edit to any other
    # field between the preview and the confirm refuses the confirm.
    state = {**before, "updated_at": _version(producer)}
    bound = {"business_id": str(producer_id), **args}
    if not confirm:
        after = dry_run(
            ctx.db,
            lambda tasks: admin_update_producer_row(
                ctx.db, producer_id, data, tasks, dry_run=True
            ),
            lambda row: _row_values(row, args),
            _admin_http_message,
        )
        warning = _joined(
            "The business already has a link to this draft (a preview or a "
            "claim link): it will see this change. Tell the admin before "
            "applying it."
            if _shared_with_business(ctx.db, producer)
            else None,
            _altered_warning(args, after),
            admin_warning(page_contradictions(producer, changes=after)),
        )
        return _admin_preview(
            ctx,
            tool,
            f"Edit the draft «{producer.name}»",
            bound,
            before,
            after,
            bound=state,
            warning=warning,
        )
    token = arguments.get("confirm_token")
    if not _write_token_ok(ctx, tool, bound, state, token):
        ctx.db.rollback()
        raise _stale_preview()
    saved = _apply_write(
        ctx,
        token,
        tool,
        ("producer", producer_id),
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
    # MEH-4443: these columns are String(100), narrower than _SHORT. Instagram
    # keeps _SHORT: a pasted profile URL is longer than the handle it becomes,
    # and the schema checks the length after normalising (_normalize_instagram).
    for key in ("city", "price_range"):
        props[key] = {"type": "string", "maxLength": 100}
    for key in (
        "has_delivery",
        "offers_delivery",
        "has_physical_location",
        "by_arrangement",
        "delivery_nationwide",
    ):
        props[key] = {"type": "boolean"}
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
        # A new link ends the one the business may already hold.
        "annotations": {**_WRITE, "destructiveHint": True},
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
