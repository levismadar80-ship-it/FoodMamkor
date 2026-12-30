# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner page content tools PR)
"""
Module:   mcp_owner_page_content
Purpose:  The owner's AI tools for what she adds to her page beside products:
          questions and answers, short updates and the page video.
Touches:  producer_faqs, producer_posts, the producer row's video columns,
          only through the dashboard's own saves (routers/producer_faqs.py,
          producer_posts.py, producer_video.py) · the owner tools' shared
          write budget.
Does NOT: add a photo to an update (the dashboard's), approve a video (the
          admin's), or take a producer_id (the business comes from the
          connection).
Related:  services/mcp_owner_page_writes.py (preview, token, save) ·
          services/mcp_owner_product_setup.py (`_ai_checked`) ·
          docs/MCP.md «Owner tools».
History:  refs MEH-2109 (27/12/2026)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Callable, cast, get_args
from uuid import UUID

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.limits import MAX_LIVE_POSTS, enforce_cap
from app.models.producer_faqs import FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, ProducerFaq
from app.models.producer_posts import POST_MAX_CHARS, ProducerPost
from app.routers import producer_faqs as faq_routes
from app.routers import producer_posts as post_routes
from app.routers import producer_video as video_routes
from app.schemas.producer_faqs import ProducerFaqEditIn, ProducerFaqNewIn
from app.schemas.producer_posts import POST_DURATION_DAYS, ProducerPostCreate
from app.services import unanswered_topics
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _EDIT_URL, _READ, _require

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok
from app.services.mcp_owner_page_writes import _page_validated, _require_write, _stale
from app.services.mcp_owner_product_setup import _ai_checked, _refusals
from app.services.producer_faqs import confirm_faq, faqs_query, stale_query
from app.services.producer_me_writes import _lock_producer_updates
from app.services.producer_posts import live_post_count, live_posts_query
from app.services.producer_video import MAX_URL_LENGTH
from app.utils.clock import israel_iso

_TOPICS = get_args(unanswered_topics.Topic)
_VIDEO_TRIES = "10/minute"  # as the dashboard's own routes
_ALERT = (
    "People who saved the business may get an alert about it, and an alert "
    "that went out cannot be taken back. Each person gets at most one such "
    "alert a week from this business; another update only shows on the page."
)


def _content_id(arguments: dict[str, Any], key: str, source: str) -> UUID:
    try:
        return UUID(str(arguments.get(key)))
    except ValueError:
        raise ToolInputError(f"{key} must be an id from {source}") from None


def _verified_email(ctx: Any) -> None:
    if not ctx.session.user.email_verified:
        raise ToolInputError(
            "Her email address is not verified yet; she verifies it from the "
            "dashboard, then this can be saved."
        )


def _delete_row(db: Session, row: Any) -> None:
    db.delete(row)
    db.commit()


def _content_saved(action: str, **extra: Any) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": True,
        "action": action,
        **extra,
        "dashboard_url": site_url(_EDIT_URL),
    }


# ------------------------------------------------------ questions and answers


def _faq_view(row: ProducerFaq, old: set[Any]) -> dict[str, Any]:
    return {
        "faq_id": str(row.id),
        "question": row.question,
        "answer": row.answer,
        "check_again": row.id in old,
    }


def _faq_rows(ctx: Any) -> list[dict[str, Any]]:
    producer_id = ctx.session.producer.id
    old = {row.id for row in stale_query(ctx.db, producer_id)}
    return [_faq_view(row, old) for row in faqs_query(ctx.db, producer_id)]


def tool_list_my_faqs(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_faqs takes no arguments")
    _require(ctx, "business:read")
    return {
        "faqs": _faq_rows(ctx),
        "asked_without_answer": [
            {"topic": row["topic"], "asked": row["asked"]}
            for row in unanswered_topics.topics_of(ctx.db, ctx.session.producer.id)
        ],
        "dashboard_url": site_url(_EDIT_URL),
    }


def _her_faq(ctx: Any, faq_id: UUID, *, lock: bool = False) -> ProducerFaq:
    with _refusals():
        return faq_routes.own_faq(ctx.db, ctx.session.producer, faq_id, lock=lock)


def _faq_bound(row: ProducerFaq) -> dict[str, Any]:
    """`updated_at` too: an answer gone over meanwhile is a different one."""
    return {
        "question": row.question,
        "answer": row.answer,
        "updated_at": row.updated_at.isoformat(),
    }


def tool_save_faq(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"faq_id", "question", "answer", "topic"})
    _require_write(ctx)
    _verified_email(ctx)
    with _refusals():
        faq_routes.faq_business(ctx.db, ctx.session.user)
    if arguments.get("faq_id") is None:
        return _new_faq(ctx, arguments)
    if "topic" in arguments:
        raise ToolInputError("topic goes only with a new question")
    return _changed_faq(ctx, arguments)


def _new_faq(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "save_faq"
    new: ProducerFaqNewIn = _page_validated(
        ProducerFaqNewIn,
        {k: arguments[k] for k in ("question", "answer", "topic") if k in arguments},
    )
    args = new.model_dump(exclude_none=True)
    action = f"Add the question «{new.question}» to her page"

    def held() -> dict[str, int]:
        return {"faqs": int(faqs_query(db, producer.id).count())}

    if not _confirm_flag(arguments):
        with _refusals():
            enforce_cap(held()["faqs"], "faqs")
        return _page_preview(ctx, tool, action, args, held(), args)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, held(), token):
        db.rollback()
        raise _stale()
    checked = _ai_checked(
        ctx,
        tool,
        "30/hour",
        lambda tasks: faq_routes.check_faq_texts(
            tasks, producer, ctx.session.user, new
        ),
    )
    # Two confirms with one token: the second waits here, then finds it spent.
    _lock_producer_updates(db, producer.id)
    if not _page_token_ok(ctx, tool, args, held(), token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> ProducerFaq:
        tasks.tasks.extend(checked.tasks)
        return faq_routes.add_faq(db, producer, new)

    return _content_saved(action, faq=_faq_view(_apply(ctx, token, save), set()))


def _changed_faq(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "save_faq"
    faq_id = _content_id(arguments, "faq_id", "list_my_faqs")
    row = _her_faq(ctx, faq_id)
    # The check reads the pair, also when one of the two changed.
    pair = {k: arguments.get(k, getattr(row, k)) for k in ("question", "answer")}
    edit: ProducerFaqEditIn = _page_validated(ProducerFaqEditIn, pair)
    after = {"question": edit.question, "answer": edit.answer}
    before = {"question": row.question, "answer": row.answer}
    same = after == before
    args = {"faq_id": str(row.id), **after}
    action = (
        f"Mark the answer to «{row.question}» as still right"
        if same
        else f"Change the question «{row.question}»"
    )
    if not _confirm_flag(arguments):
        return _page_preview(
            ctx, tool, action, args, before, after, bound=_faq_bound(row)
        )
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _faq_bound(row), token):
        db.rollback()
        raise _stale()
    checked = BackgroundTasks()
    if not same:
        checked = _ai_checked(
            ctx,
            tool,
            "30/hour",
            lambda tasks: faq_routes.check_faq_texts(
                tasks, producer, ctx.session.user, edit
            ),
        )
    row = _her_faq(ctx, faq_id, lock=True)
    if not _page_token_ok(ctx, tool, args, _faq_bound(row), token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> ProducerFaq:
        tasks.tasks.extend(checked.tasks)
        if not same:
            return faq_routes.edit_faq(db, producer, faq_id, edit)
        confirm_faq(db, producer.id, faq_id)
        return _her_faq(ctx, faq_id)

    return _content_saved(action, faq=_faq_view(_apply(ctx, token, save), set()))


def tool_delete_faq(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"faq_id"})
    _require_write(ctx)
    db: Session = ctx.db
    tool = "delete_faq"
    faq_id = _content_id(arguments, "faq_id", "list_my_faqs")
    confirmed = _confirm_flag(arguments)
    row = _her_faq(ctx, faq_id, lock=confirmed)
    args = {"faq_id": str(row.id)}
    action = f"Delete the question «{row.question}» for good (it cannot be undone)"
    if not confirmed:
        before = {"question": row.question, "answer": row.answer}
        return _page_preview(
            ctx, tool, action, args, before, {"deleted": True}, bound=_faq_bound(row)
        )
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _faq_bound(row), token):
        db.rollback()
        raise _stale()
    _apply(ctx, token, lambda _tasks: _delete_row(db, row))
    return _content_saved(action)


# ------------------------------------------------------ updates


def _update_view(post: ProducerPost) -> dict[str, Any]:
    # MEH-4467: one that waits for the time she chose is not on the page yet.
    waits = cast(datetime | None, post.publish_at)
    up = {"goes_up_at": waits} if waits else {"posted_at": post.created_at}
    return {
        "update_id": str(post.id),
        "text": post.body,
        "has_photo": bool(post.image_url),
        **{k: israel_iso(cast(datetime, at)) for k, at in up.items()},
        "comes_down_at": israel_iso(cast(datetime, post.expires_at)),
    }


def _video_state(producer: Any) -> dict[str, Any]:
    seen = video_routes.owner_video_view(producer)
    return {
        "on_page": seen.live.url if seen.live else None,
        "waiting_for_check": seen.pending.url if seen.pending else None,
        "returned_because": seen.rejection_reason,
        "stopped_working": seen.status == "broken",
    }


def tool_list_my_updates(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_updates takes no arguments")
    _require(ctx, "business:read")
    producer = ctx.session.producer
    return {
        "updates": [_update_view(p) for p in live_posts_query(ctx.db, producer.id)],
        "video": _video_state(producer),
        "dashboard_url": site_url(_EDIT_URL),
    }


def tool_publish_update(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"text", "days"})
    _require_write(ctx)
    _verified_email(ctx)
    db: Session = ctx.db
    user, producer = ctx.session.user, ctx.session.producer
    tool = "publish_update"
    with _refusals():
        post_routes.updates_business(db, user)
    new: ProducerPostCreate = _page_validated(
        ProducerPostCreate,
        {"body": arguments.get("text"), "days": arguments.get("days", 30)},
    )
    args = {"text": new.body, "days": new.days}
    action = f"Post an update on her page for {new.days} days"

    # On the page or not decides whether an alert goes out, so the yes binds it.
    def held() -> dict[str, Any]:
        return {
            "updates": live_post_count(db, producer.id),
            "alerts": producer.status == "approved",
        }

    if not _confirm_flag(arguments):
        with _refusals():
            enforce_cap(held()["updates"], "posts")
        now = held()
        shown = {"updates": now["updates"]}
        preview = _page_preview(ctx, tool, action, args, shown, args, bound=now)
        preview["effect"] = _ALERT if now["alerts"] else None
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, held(), token):
        db.rollback()
        raise _stale()
    verdicts: list[str | None] = []
    checked = _ai_checked(
        ctx,
        tool,
        "20/hour",
        lambda tasks: verdicts.append(
            post_routes.check_post_text(tasks, producer, user, new)
        ),
    )
    _lock_producer_updates(db, producer.id)
    db.refresh(producer, with_for_update=True)  # approved while the AI read it?
    if not _page_token_ok(ctx, tool, args, held(), token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> ProducerPost:
        tasks.tasks.extend(checked.tasks)
        return post_routes.add_post(db, producer, new, verdicts[0], tasks)

    return _content_saved(action, update=_update_view(_apply(ctx, token, save)))


def tool_delete_update(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"update_id"})
    _require_write(ctx)
    db: Session = ctx.db
    tool = "delete_update"
    update_id = _content_id(arguments, "update_id", "list_my_updates")
    confirmed = _confirm_flag(arguments)
    with _refusals():
        post = post_routes.own_post(db, ctx.session.producer, update_id, lock=confirmed)
    args = {"update_id": str(post.id)}
    before = _update_view(post)
    action = "Delete this update from her page for good (it cannot be undone)"
    if not confirmed:
        return _page_preview(ctx, tool, action, args, before, {"deleted": True})
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, before, token):
        db.rollback()
        raise _stale()
    _apply(ctx, token, lambda _tasks: _delete_row(db, post))
    return _content_saved(action)


# ------------------------------------------------------ the page video


def _video_effect(parsed: Any, now: dict[str, Any]) -> str:
    waiting = now["waiting_for_check"]
    if parsed is None:
        return "The video, and one that waits for a check, are removed."
    if parsed.url == now["on_page"]:
        dropped = " The one that waits for a check is dropped." if waiting else ""
        return f"This video is already on her page and stays there.{dropped}"
    if parsed.url == waiting:
        return "This video already waits for Mehamakor's check; nothing changes."
    replaced = " It replaces the one that waits for a check now." if waiting else ""
    return (
        "Mehamakor checks a new video before it is on the page. Until then the "
        f"page stays as it is.{replaced}"
    )


def tool_set_page_video(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"url", "remove"})
    _require_write(ctx)
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "set_page_video"
    remove = arguments.get("remove", False)
    if not isinstance(remove, bool):
        raise ToolInputError("remove must be true or false")
    if remove == ("url" in arguments):
        raise ToolInputError("Give the url of one video, or remove=true.")
    parsed = None
    if not remove:
        url = arguments["url"]
        if not isinstance(url, str) or len(url) > MAX_URL_LENGTH:
            raise ToolInputError("url must be a link to one video")
        with _refusals():
            parsed = video_routes.parse_video_or_422(url)
    args = {"url": parsed.url} if parsed else {"remove": True}
    action = "Send a video for her page" if parsed else "Take the video off her page"
    confirmed = _confirm_flag(arguments)
    if confirmed:
        _lock_producer_updates(db, producer.id)
        # The row lock too: the admin's approve and reject take only that one.
        db.refresh(producer, with_for_update=True)
    before = _video_state(producer)
    if not confirmed:
        preview = _page_preview(ctx, tool, action, args, before, args)
        preview["effect"] = _video_effect(parsed, before)
        # Not the shared line: a new video does not go live when applied.
        preview["next_step"] = (
            "Tell the owner what is in effect, in her language. Only if she "
            "says yes, call this tool again with the same arguments, "
            "confirm=true and this confirm_token."
        )
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, before, token):
        db.rollback()
        raise _stale()

    def save(_tasks: BackgroundTasks) -> Any:
        if parsed:
            return video_routes.send_video(db, producer.id, parsed)
        return video_routes.drop_video(db, producer.id)

    _apply(ctx, token, save, attempts=(tool, _VIDEO_TRIES))
    db.refresh(producer)
    return _content_saved(action, video=_video_state(producer))


# ------------------------------------------------------ tool list

_NO_ARGS = {"type": "object", "properties": {}, "additionalProperties": False}
_ID = {"type": "string", "maxLength": 40}


def _write_schema(properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {**properties, **_CONFIRM},
        "required": required,
        "additionalProperties": False,
    }


_GONE = {**_WRITE, "destructiveHint": True}

PAGE_CONTENT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_faqs",
        "title": "My questions and answers",
        "description": (
            "The questions and answers on her page (the site's chat answers "
            "customers from them), which answers are old enough to go over, "
            "and the topics customers asked the chat about that her page does "
            "not answer."
        ),
        "inputSchema": _NO_ARGS,
        "annotations": _READ,
    },
    {
        "name": "save_faq",
        "title": "Add or change a question and answer",
        "description": (
            "Without faq_id: add a question and its answer; topic, when it "
            "answers one from asked_without_answer (it then leaves that list). With faq_id (from "
            "list_my_faqs): change the question, the answer or both. faq_id "
            "alone says an old answer is still right. Write only what the "
            "owner said; never make up a fact about her business. Preview "
            "first, then confirm."
        ),
        "inputSchema": _write_schema(
            {
                "faq_id": _ID,
                "question": {"type": "string", "maxLength": FAQ_QUESTION_MAX},
                "answer": {"type": "string", "maxLength": FAQ_ANSWER_MAX},
                "topic": {"type": "string", "enum": list(_TOPICS)},
            },
            [],
        ),
        "annotations": _WRITE,
    },
    {
        "name": "delete_faq",
        "title": "Delete a question and answer",
        "description": (
            "Delete one question and its answer from her page for good. "
            "faq_id from list_my_faqs. Preview first, then confirm."
        ),
        "inputSchema": _write_schema({"faq_id": _ID}, ["faq_id"]),
        "annotations": _GONE,
    },
    {
        "name": "list_my_updates",
        "title": "My updates and video",
        "description": (
            "The updates on her page now, newest first, and the page video: "
            "the one shown, one that waits for Mehamakor's check, and why one "
            "was returned."
        ),
        "inputSchema": _NO_ARGS,
        "annotations": _READ,
    },
    {
        "name": "publish_update",
        "title": "Post an update",
        "description": (
            "Post a short update on her page, such as a new product or a "
            f"change in the week's hours. Up to {MAX_LIVE_POSTS} at a time; it "
            "comes down by itself after `days`. People who saved the business "
            "may get an alert, at most one a week each. A photo is added only "
            "in the dashboard, and an update cannot be edited, only deleted. "
            "Preview first, then confirm."
        ),
        "inputSchema": _write_schema(
            {
                "text": {"type": "string", "maxLength": POST_MAX_CHARS},
                "days": {
                    "type": "integer",
                    "enum": list(POST_DURATION_DAYS),
                    "minimum": min(POST_DURATION_DAYS),
                    "maximum": max(POST_DURATION_DAYS),
                    "description": "How long it stays. 30 when left out.",
                },
            },
            ["text"],
        ),
        "annotations": _WRITE,
    },
    {
        "name": "delete_update",
        "title": "Delete an update",
        "description": (
            "Take one update off her page for good. update_id from "
            "list_my_updates. Preview first, then confirm."
        ),
        "inputSchema": _write_schema({"update_id": _ID}, ["update_id"]),
        "annotations": _GONE,
    },
    {
        "name": "set_page_video",
        "title": "Set or remove the page video",
        "description": (
            "Send a link to one YouTube, Instagram or Facebook video for her "
            "page (Mehamakor checks it first), or remove=true to take the "
            "video off. Preview first, then confirm."
        ),
        "inputSchema": _write_schema(
            {
                "url": {"type": "string", "maxLength": MAX_URL_LENGTH},
                "remove": {"type": "boolean"},
            },
            [],
        ),
        "annotations": _GONE,
    },
]

PAGE_CONTENT_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_faqs": tool_list_my_faqs,
    "save_faq": tool_save_faq,
    "delete_faq": tool_delete_faq,
    "list_my_updates": tool_list_my_updates,
    "publish_update": tool_publish_update,
    "delete_update": tool_delete_update,
    "set_page_video": tool_set_page_video,
}
