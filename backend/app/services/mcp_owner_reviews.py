# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner reviews and stats tools PR)
"""
Module:   mcp_owner_reviews
Purpose:  Owner MCP tools for what customers say and how the page is doing:
          list the reviews of her business, reply to one (or clear the
          reply), and read her page's numbers. The reply is preview, then
          confirm, like every owner write tool.
Touches:  producer_reviews.reply, only through the dashboard's own path
          (routers/reviews.apply_review_reply: the AI check, the reviewer's
          email on a first reply) · the owner tools' shared write budget ·
          reads routers/producer_me_analytics.producer_analytics.
Does NOT: hide or delete a review (only the admin can), name a reviewer,
          or return the pickup-host emails the dashboard's numbers carry.
Related:  services/mcp_owner_page_writes.py (preview, token, budget) ·
          routers/reviews.py set_review_reply · docs/MCP.md «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import ProducerReview
from app.routers.producer_me_analytics import producer_analytics
from app.routers.reviews import apply_review_reply
from app.schemas.reviews import ReviewReplyUpdate
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _READ, _require

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok
from app.services.mcp_owner_page_writes import _page_validated, _require_write, _stale

if TYPE_CHECKING:  # it imports this module
    from app.services.mcp_owner_tools import OwnerContext

_REVIEWS_URL = "producer/dashboard/reviews"
_STATS_URL = "producer/dashboard/insights"
_WINDOWED = (
    "profile_views",
    "search_appearances",
    "whatsapp_clicks",
    "contact_clicks",
    "share_visits",
)
_PLAIN = (
    "follower_count",
    "new_followers_this_week",
    "average_rating",
    "total_reviews",
    "conversion_rate",
)


def _iso_utc(value: Any) -> Any:
    return value.isoformat() if value is not None else None


def _review_view(review: ProducerReview) -> dict[str, Any]:
    return {
        "review_id": str(review.id),
        "stars": review.stars,
        # MEH-4900: a review an admin hid is not read to an assistant.
        "text": None if review.is_hidden else review.body,
        "created_at": _iso_utc(review.created_at),
        "hidden": bool(review.is_hidden),
        "reply": review.reply,
        "reply_at": _iso_utc(review.reply_at) if review.reply else None,
    }


def tool_list_my_reviews(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_reviews takes no arguments")
    _require(ctx, "business:read")
    rows = (
        ctx.db.query(ProducerReview)
        .filter(ProducerReview.producer_id == ctx.session.producer.id)
        .order_by(ProducerReview.created_at.desc())
        .limit(100)
        .all()
    )
    return {
        "reviews": [_review_view(r) for r in rows],
        "dashboard_url": site_url(_REVIEWS_URL),
    }


def _her_review(ctx: OwnerContext, raw: Any, *, lock: bool = False) -> ProducerReview:
    try:
        review_id = UUID(str(raw))
    except ValueError:
        raise ToolInputError("review_id must be an id from list_my_reviews") from None
    query = ctx.db.query(ProducerReview).filter(
        ProducerReview.id == review_id,
        ProducerReview.producer_id == ctx.session.producer.id,
    )
    if lock:
        query = query.populate_existing().with_for_update()
    review = query.first()
    if review is None:
        raise ToolInputError("No review with that id for this business.")
    return review


def _reply_bound(review: ProducerReview) -> dict[str, Any]:
    return {"reply": review.reply, "text": review.body}


def tool_reply_to_review(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"review_id", "reply"})
    _require_write(ctx)
    db: Session = ctx.db
    review = _her_review(ctx, arguments.get("review_id"))
    if "reply" not in arguments:
        raise ToolInputError('Give reply: her answer, or "" to remove it.')
    data: ReviewReplyUpdate = _page_validated(
        ReviewReplyUpdate, {"reply": arguments["reply"]}
    )
    tool = "reply_to_review"
    args = {"review_id": str(review.id), "reply": data.reply}
    if not data.reply:
        action = "Remove her reply from this review"
    elif review.reply:
        action = "Change her reply to this review"
    else:
        action = "Reply to this review on her page (the reviewer is emailed)"
    if not _confirm_flag(arguments):
        return _page_preview(
            ctx,
            tool,
            action,
            args,
            {"reply": review.reply},
            {"reply": data.reply or None},
            bound=_reply_bound(review),
        )
    review = _her_review(ctx, review.id, lock=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _reply_bound(review), token):
        db.rollback()
        raise _stale()
    user = ctx.session.user
    # The dashboard's reply route allows 30 an hour; every try counts (each
    # is one AI check of the reply, and a refused confirm keeps its token).
    _apply(
        ctx,
        token,
        lambda tasks: apply_review_reply(db, user, review, data, tasks),
        attempts=(tool, "30/hour"),
    )
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "review": _review_view(_her_review(ctx, review.id)),
        "dashboard_url": site_url(_REVIEWS_URL),
    }


def tool_get_my_stats(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("get_my_stats takes no arguments")
    _require(ctx, "business:read")
    numbers = producer_analytics(user=ctx.session.user, db=ctx.db)
    out: dict[str, Any] = {}
    for key in _WINDOWED:
        window = numbers[key]
        out[key] = {k: int(window[k]) for k in ("last_7d", "last_30d", "total")}
    for key in _PLAIN:
        out[key] = numbers[key]
    joins = numbers["group_buy_joins_30d"]
    out["group_buy_joins_30d"] = {"people": joins["people"], "units": joins["units"]}
    out["top_cities"] = [
        {"city": row["city"], "count": row["count"]} for row in numbers["top_cities"]
    ]
    out["dashboard_url"] = site_url(_STATS_URL)
    return out


# ------------------------------------------------------ tool list

REVIEW_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_reviews",
        "title": "Reviews of my business",
        "description": (
            "The reviews customers left on her page, newest first: stars, "
            "text, her reply if any, and each review_id. Hidden ones (taken "
            "down by Mehamakor) are marked. Reviewers are not named."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "reply_to_review",
        "title": "Reply to a review",
        "description": (
            "Her public reply under a review on her page, in her own words; "
            "the reviewer is emailed on a first reply. A reply replaces the "
            'one before it; "" removes it. Mehamakor checks the text '
            "automatically. review_id from list_my_reviews. Preview first, "
            "then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "review_id": {"type": "string", "maxLength": 40},
                "reply": {"type": "string", "maxLength": 1000},
                **_CONFIRM,
            },
            "required": ["review_id", "reply"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "get_my_stats",
        "title": "How my page is doing",
        "description": (
            "Her page's numbers, as the dashboard shows them: views, search "
            "appearances, WhatsApp and contact clicks and visits through links "
            "she shared (last 7 days, last 30 days, all time), followers, "
            "rating, the cities views come from, and group-buy joins."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
]

REVIEW_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_reviews": tool_list_my_reviews,
    "reply_to_review": tool_reply_to_review,
    "get_my_stats": tool_get_my_stats,
}
