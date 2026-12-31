"""
Module:   mcp_admin_outward
Purpose:  The admin MCP tools for the steps that reach a business owner or
          the public (chunk 3b-2): the owner invite, the claim link, the
          publish with consent and the thanks to a suggester. Each tool only
          CHECKS: it says whether the step would go through now, what would
          stop it, what pressing the button would do, and the admin page
          where the button is. The admin presses it herself on the site.
Touches:  reads producers, users (owner, taken email, verified suggester),
          outreach_leads, share_links (none written) and the slug check
          (services/producer_approval.assert_slug_decided, which only reads).
Does NOT: send, publish, mint a link or a token, stamp anything, set the
          consent tick, or lock a row. Every write stays on the existing
          admin endpoints (routers/producer_owner_invite.py,
          routers/producer_claim.py, routers/producer_draft_preview.py,
          routers/admin_outreach.py), behind the admin's own press.
Related:  services/mcp_admin_tools.py (the server) · docs/MCP.md «The admin
          server» · tests/test_admin_mcp_outward.py (the same states refused
          here and by each endpoint).
History:  admin MCP chunk 3b-2 (11/12/2026, refs MEH-2109). Sapir chose
          "tap only outward actions": drafts and leads are written from
          chat; anything that reaches a person or publishes waits for her
          press.

Why check instead of act: a message, an invite or a page going live is
seen by someone outside, and cannot be taken back. A prompt hidden in a
lead's notes or a business description could otherwise steer the chat into
sending one. A read-only check cannot send anything, so nothing here needs a
confirm token or a write budget.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Callable, cast

from fastapi import HTTPException
from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Producer, User
from app.models.admin_ops import OutreachLead
from app.services.outreach_leads import THANKABLE_STATUS
from app.routers.producer_claim import _has_owner
from app.routers.producer_draft_preview import _ownerless_draft
from app.routers.producer_owner_invite import _INVITABLE_STATUSES, _email_taken
from app.services.invite_gate import GAP_PHOTO, GAP_RECEIVING, content_gaps
from app.services.leads_sync import _iso
from app.services.mcp_directory import ToolInputError, site_url
from app.schemas.schemas import EMAIL_MAX_LENGTH
from app.services.producer_approval import assert_slug_decided
from app.services.signup_race import canonical_email

_EMAIL = TypeAdapter(EmailStr)

_READ_ONLY = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "openWorldHint": False,
    "idempotentHint": True,
}


# mcp_admin_tools._require_admin_scope, which imports this module to build
# the server; a copy here keeps the import one-way.
def _require_read_scope(ctx: Any) -> None:
    if not ctx.session.has_scope("admin:read"):
        raise ToolInputError(
            "This connection was not given 'admin:read'. Ask the admin to connect again."
        )


def _id_argument(value: Any, name: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise ToolInputError(f"{name} must be an id (UUID)") from None


def _business_for_check(db: Session, arguments: dict[str, Any]) -> Producer:
    producer_id = _id_argument(arguments.get("business_id"), "business_id")
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is None:
        raise ToolInputError("No business with this id")
    return producer


def _owner_section_url(producer: Producer) -> str:
    # The owner invite, the claim link and the publish-with-consent panel all
    # sit in this tab of the edit page (AccountLinkPanel, then
    # PublishWithConsentPanel), so one link lands on each of them.
    return site_url(f"he/admin/producers/{producer.id}/edit?tab=owner")


def _business_check(
    producer: Producer, problems: list[str], press: str, notes: list[str]
) -> dict[str, Any]:
    return {
        "business_id": str(producer.id),
        "name": producer.name,
        "status": str(producer.status or "draft"),
        "ready": not problems,
        "problems": problems,
        "notes": notes,
        "press_on_site": press,
        "open_url": _owner_section_url(producer),
    }


def _email_problems(db: Session, email: str) -> list[str]:
    """The invite body's email field (EmailStr, at most EMAIL_MAX_LENGTH),
    then create_owner_invite's taken check."""
    if len(email) > EMAIL_MAX_LENGTH:
        return ["The email address is not valid."]
    try:
        _EMAIL.validate_python(email)
    except ValidationError:
        return ["The email address is not valid."]
    if _email_taken(db, email):
        return ["This email already has a Mehamakor account, so it cannot be invited."]
    return []


def admin_prepare_owner_invite(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """Mirror of create_owner_invite's refusals (_load_invitable, the photo
    gate, the taken email), in the same order, without the row lock."""
    _require_read_scope(ctx)
    db: Session = ctx.db
    producer = _business_for_check(db, arguments)
    problems: list[str] = []
    if producer.status not in _INVITABLE_STATUSES:
        problems.append(
            "Only an approved or hidden (inactive) business can be handed to its "
            "owner. A draft gets a claim link instead."
        )
    if _has_owner(db, producer.id):  # type: ignore[arg-type]
        problems.append("This business already has an owner account.")
    elif producer.owner_invite_accepted_at is not None:
        problems.append("An owner invite was already accepted for this business.")
    if GAP_PHOTO in content_gaps(db, producer):
        problems.append("The page has no photo yet. Add at least one first.")

    email = canonical_email(str(arguments.get("email") or "")) or None
    if email is not None:
        problems.extend(_email_problems(db, email))

    notes: list[str] = []
    if producer.owner_invite_sent_at is not None and producer.owner_invite_token_hash:
        notes.append(
            "An invite is already open (sent "
            f"{_iso(cast(datetime | None, producer.owner_invite_sent_at))}). A new one replaces it, "
            "and the old link stops working."
        )
    if producer.status == "inactive":
        notes.append(
            "The page is hidden. It goes live when the owner accepts the invite."
        )
    press = (
        "On the business's admin page, in the owner section, the admin types the "
        "owner's name and, if she has one, an email; ticks that the owner agreed "
        "in writing and writes where; then presses the invite button. "
        + (
            "With an email, the invite mail goes out at once."
            if email
            else "With no email nothing is sent: the site shows a link to copy."
        )
    )
    out = _business_check(producer, problems, press, notes)
    out["email_given"] = email is not None
    return out


def admin_prepare_claim_link(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """Mirror of create_claim_link's refusals, without the lock or the mint."""
    _require_read_scope(ctx)
    db: Session = ctx.db
    producer = _business_for_check(db, arguments)
    problems: list[str] = []
    if producer.status != "draft":
        problems.append(
            "A claim link is only for a draft that was not sent for review. A live "
            "or hidden business gets an owner invite instead."
        )
    if _has_owner(db, producer.id):  # type: ignore[arg-type]
        problems.append("This page was already claimed by an account.")
    notes: list[str] = []
    if producer.claim_link_sent_at is not None:
        notes.append(
            "A claim link was made on "
            f"{_iso(cast(datetime | None, producer.claim_link_sent_at))}. A new link cancels it."
        )
    press = (
        "On the business's admin page, in the owner section, the admin presses "
        "the claim link button and copies the link. The site sends nothing: "
        "she sends the link herself."
    )
    return _business_check(producer, problems, press, notes)


_SLUG_MESSAGES = {
    "slug_required": "The business has no English web address yet.",
    "slug_taken": "That English web address is taken.",
    "slug_not_latin": (
        "The address can hold only English letters, digits and single hyphens "
        "inside, up to 40 characters."
    ),
    "slug_charset_not_allowed": "The address has characters that are not allowed.",
}


def _slug_check(db: Session, producer: Producer, slug: str | None) -> dict[str, Any]:
    """assert_slug_decided only reads (the free-variant search is queries);
    its refusals carry a code and, for two of them, a suggested address. The
    Hebrew details are for the admin page; the chat gets English."""
    try:
        chosen = assert_slug_decided(db, producer, slug)
    except HTTPException as exc:
        detail = exc.detail
        if isinstance(detail, dict):
            code = str(detail.get("code") or "")
            return {
                "problem": _SLUG_MESSAGES.get(code, "The address is not settled."),
                "suggested_slug": detail.get("suggested"),
            }
        # The one string detail: a reserved word (_guard_supplied_slug, 400).
        return {
            "problem": "That address is reserved for the site. Choose another.",
            "suggested_slug": None,
        }
    # The page's own address wins over a typed one (_mint_slug_if_absent).
    return {"problem": None, "slug": producer.slug or chosen, "suggested_slug": None}


def admin_prepare_publish_with_consent(
    ctx: Any, arguments: dict[str, Any]
) -> dict[str, Any]:
    """Mirror of publish_draft_with_consent's refusals (ownerless producer
    draft, the content gates, the English address), without publishing."""
    _require_read_scope(ctx)
    db: Session = ctx.db
    producer = _business_for_check(db, arguments)
    problems: list[str] = []
    if not _ownerless_draft(db, producer):
        problems.append(
            "Only a business draft with no owner account can be published with "
            "the owner's consent."
        )
    gaps = content_gaps(db, producer)
    if GAP_PHOTO in gaps:
        problems.append("The page has no photo yet. Add at least one first.")
    if GAP_RECEIVING in gaps:
        problems.append(
            "The page does not say how customers receive the goods. Fill one: "
            "opening hours, by_arrangement, a pickup point, a market stand, "
            "delivery cities or partner stores. Never guess; ask the business."
        )
    # Not stripped: the endpoint takes the query value as typed.
    raw_slug = arguments.get("slug")
    slug = str(raw_slug) if raw_slug else None
    address = _slug_check(db, producer, slug)
    if address["problem"]:
        suggested = address["suggested_slug"]
        problems.append(
            f"{address['problem']} Suggested: {suggested}. The admin confirms it "
            "or types another."
            if suggested
            else str(address["problem"])
        )
    notes: list[str] = []
    if slug and producer.slug and not address["problem"]:
        # _mint_slug_if_absent writes a typed address only when the page has
        # none, so the page keeps the one it has (Fable review 11/12).
        notes.append(
            f"The page already has the address {producer.slug}; the one typed "
            "is not applied."
        )
    if not producer.phone_verified:
        notes.append(
            "The WhatsApp number is not verified. The page goes live anyway, "
            "and the owner can verify it after the invite."
        )
    press = (
        "On the business's admin page, in the publish-with-consent panel, the "
        "admin ticks that the owner agreed in writing, writes where, adds the "
        "screenshot if she has one, confirms the English address and presses "
        "publish. The page goes live at once."
    )
    out = _business_check(producer, problems, press, notes)
    out["slug"] = None if address["problem"] else address.get("slug")
    out["suggested_slug"] = address["suggested_slug"]
    return out


def admin_prepare_thank_suggester(
    ctx: Any, arguments: dict[str, Any]
) -> dict[str, Any]:
    """Mirror of thank_suggester's five refusals, in its order, without the mail."""
    _require_read_scope(ctx)
    db: Session = ctx.db
    lead_id = _id_argument(arguments.get("lead_id"), "lead_id")
    lead = db.query(OutreachLead).filter(OutreachLead.id == lead_id).first()
    if lead is None:
        raise ToolInputError("No lead with this id")
    problems: list[str] = []
    email = canonical_email(str(lead.suggested_by_email or ""))
    if not email:
        problems.append("The suggestion has no email address.")
    if not lead.suggester_wants_update:
        problems.append("The person who suggested it did not ask for an update.")
    if email:
        verified = (
            db.query(User.id)
            .filter(func.lower(User.email) == email, User.email_verified.is_(True))
            .first()
        )
        if verified is None:
            problems.append(
                "The suggestion's email does not belong to a verified account, so "
                "no mail goes to it."
            )
    if lead.suggester_thanked_at is not None:
        problems.append(
            f"A thank-you was already sent ({_iso(cast(datetime | None, lead.suggester_thanked_at))})."
        )
    if lead.status != THANKABLE_STATUS:
        problems.append(
            "The business has not joined yet (the lead is not 'registered')."
        )
    return {
        "lead_id": str(lead.id),
        "name": lead.name,
        "status": lead.status,
        "ready": not problems,
        "problems": problems,
        "press_on_site": (
            "On the outreach page, the admin finds this lead (filter by status "
            "'registered' or search its name) and presses the thank button. The "
            "thank-you mail goes out at once."
        ),
        "open_url": site_url("he/admin/outreach"),
    }


def _id_schema(name: str) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {name: {"type": "string", "format": "uuid", "maxLength": 36}},
        "required": [name],
        "additionalProperties": False,
    }


_PRESS = (
    " It sends nothing and changes nothing: it says whether the step would go "
    "through now, what would stop it, and where on the admin site the admin "
    "presses the button herself."
)

OUTWARD_TOOLS: list[dict[str, Any]] = [
    {
        "name": "admin_prepare_owner_invite",
        "title": "Check an owner invite",
        "description": (
            "Checks whether an approved or hidden business can be handed to its "
            "owner with an invite." + _PRESS
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "business_id": {"type": "string", "format": "uuid", "maxLength": 36},
                "email": {
                    "type": "string",
                    "maxLength": EMAIL_MAX_LENGTH,
                    "description": "The owner's email, if the admin has one.",
                },
            },
            "required": ["business_id"],
            "additionalProperties": False,
        },
        "annotations": _READ_ONLY,
    },
    {
        "name": "admin_prepare_claim_link",
        "title": "Check a claim link",
        "description": (
            "Checks whether a draft page can get a claim link for its owner." + _PRESS
        ),
        "inputSchema": _id_schema("business_id"),
        "annotations": _READ_ONLY,
    },
    {
        "name": "admin_prepare_publish_with_consent",
        "title": "Check a publish with consent",
        "description": (
            "Checks whether a draft page can go live with its owner's written "
            "consent, including its English web address." + _PRESS
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "business_id": {"type": "string", "format": "uuid", "maxLength": 36},
                "slug": {
                    "type": "string",
                    "maxLength": 60,
                    "description": "The English web address the admin wants, if any.",
                },
            },
            "required": ["business_id"],
            "additionalProperties": False,
        },
        "annotations": _READ_ONLY,
    },
    {
        "name": "admin_prepare_thank_suggester",
        "title": "Check a thank-you to a suggester",
        "description": (
            "Checks whether the person who suggested a business can be thanked "
            "by email now that it joined." + _PRESS
        ),
        "inputSchema": _id_schema("lead_id"),
        "annotations": _READ_ONLY,
    },
]

OUTWARD_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "admin_prepare_owner_invite": admin_prepare_owner_invite,
    "admin_prepare_claim_link": admin_prepare_claim_link,
    "admin_prepare_publish_with_consent": admin_prepare_publish_with_consent,
    "admin_prepare_thank_suggester": admin_prepare_thank_suggester,
}

__all__ = ["OUTWARD_HANDLERS", "OUTWARD_TOOLS"]
