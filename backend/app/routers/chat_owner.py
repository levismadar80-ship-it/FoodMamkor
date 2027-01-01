# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner assistant PR)
"""
Module:   chat_owner
Purpose:  POST /chat/owner — the assistant inside the business owner's
          dashboard. It knows her business (status, what still blocks
          «שליחה לבדיקה», empty fields), the screen she is on and every
          dashboard screen, and can hand back a draft of the page fields or of
          products from what she wrote, or open an existing card in the chat
          (menu upload, photos, send for review).
Touches:  reads the owner's producer row and the categories; the Anthropic
          API (fast tier) and, for a draft, services/page_filler.py or
          services/menu_reader.py (read_menu_text).
Does NOT: write. A draft is a suggestion: the widget shows it field by field
          and PUT /producers/me saves only what she ticks (the same route and
          validation as the edit cards). The public site chat stays in
          routers/chat.py, anonymous.
Related:  app/services/owner_assistant.py (prompt + facts) ·
          app/routers/chat.py (client, caps, site knowledge — REUSES) ·
          app/routers/page_fill.py (the same draft, from a text box)
History:  owner assistant (26/11); products, cards in the chat, English,
          unanswered questions (26/11, MEH-3902).
"""

import hashlib
import json
import logging
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Request
from limits import parse as parse_limit
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.config import ai_fast_request_kwargs
from app.database import get_db
from app.models import Category, User
from app.rate_limit import get_real_client_ip, limiter
from app.routers import chat as site_chat  # REUSES client, caps, knowledge
from app.schemas.owner_chat import (
    OwnerAction,
    OwnerChange,
    OwnerChatRequest,
    OwnerChatResponse,
    OwnerConfirmRequest,
    OwnerConfirmResponse,
)
from app.schemas.page_fill import TEXT_MIN, PageDraft
from app.services import (
    ai_budget,
    ai_text,
    menu_reader,
    owner_assistant,
    owner_assistant_tools,
    owner_assistant_turn,
    page_filler,
)
from app.services.ai_client import log_stopped
from app.services.chat_intent_router import cached_text_block, log_cache_usage

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["chat"])

MAX_OUTPUT_TOKENS = 600
DAILY_CAP = "150/day"

# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md.
NOT_FOUND_DETAIL = "בית העסק לא נמצא"
EMPTY_DETAIL = "השיחה ריקה. כתבו הודעה ונסו שוב."

# Fixed lines, per interface language (the model's own answers follow the
# prompt's language line).
LINES: dict[str, dict[str, str]] = {
    "he": {
        "draft_ready": 'הכנתי הצעה למילוי. סמנו מה לשמור ולחצו "שמירה".',
        "draft_nothing": (
            "לא מצאתי בטקסט פרטים שאפשר למלא בחנות שלכם. כתבו בכמה משפטים מה העסק "
            "מוכר, איפה, באילו שעות ואיך יוצרים קשר."
        ),
        "draft_too_short": (
            "בשמחה. כתבו לי בכמה משפטים מה העסק מוכר, איפה, באילו שעות ואיך "
            "יוצרים קשר, ואכין הצעה למילוי."
        ),
        "draft_failed": (
            "לא הצלחתי לקרוא את הטקסט כרגע. אפשר למלא את הפרטים ידנית ב- "
            "/producer/dashboard/edit."
        ),
        "products_ready": 'אלה המוצרים שמצאתי. בדקו כל שורה, תקנו מה שצריך ולחצו "הוספה".',
        "products_nothing": (
            "לא מצאתי מוצרים בטקסט. כתבו שם ומחיר לכל מוצר, או העלו צילום של "
            "התפריט כאן."
        ),
        "products_failed": (
            "לא הצלחתי לקרוא את המוצרים כרגע. אפשר להעלות צילום תפריט כאן, או "
            "להוסיף ב- /producer/dashboard/edit#products."
        ),
        "add_products": "אפשר לצלם את התפריט או המחירון ולהעלות אותו כאן. אראה לכם את המוצרים לבדיקה לפני שהם נוספים.",
        "upload_photos": "אפשר להעלות כאן תמונות של העסק. התמונה הראשונה היא התמונה הראשית.",
        "send_for_review": "כאן מאמתים את הוואטסאפ ושולחים את החנות שלכם לבדיקה.",
        "failed": "משהו השתבש בצד שלי. נסו שוב בעוד רגע.",
        "unclear": "לא הצלחתי להבין את השאלה. אפשר לנסח אותה מחדש?",
        "heavy_limit": (
            "להיום הכנתי כבר את כל ההצעות שאפשר. אפשר להמשיך מחר, או למלא "
            "ישירות ב- /producer/dashboard/edit."
        ),
        "offline": site_chat.OFFLINE_REPLY,
        # MEH-2109: a change to her page, waiting for her button.
        "change_saved": "השינוי נשמר.",
        "change_failed": "השינוי לא נשמר בגלל תקלה. אפשר ללחוץ שוב בעוד רגע.",
        "change_stale": (
            "השינוי לא נשמר, כי עברה יותר מרבע שעה או שהחנות שלכם עודכנה בינתיים. "
            "כתבו לי שוב מה לשנות ואכין שינוי חדש."
        ),
    },
    "en": {
        "draft_ready": "I've prepared a suggestion. Tick what to keep and tap Save.",
        "draft_nothing": (
            "I couldn't find page details in the text. Write a few sentences: "
            "what you sell, where, your hours and how to reach you."
        ),
        "draft_too_short": (
            "Happy to. Write a few sentences about what you sell, where, your "
            "hours and how to reach you, and I'll prepare a suggestion."
        ),
        "draft_failed": (
            "I couldn't read the text right now. You can fill in the details at "
            "/producer/dashboard/edit."
        ),
        "products_ready": "Here are the products I found. Check each row, fix what's needed and tap Add.",
        "products_nothing": (
            "I couldn't find products in the text. Write a name and price for "
            "each product, or upload a photo of your menu here."
        ),
        "products_failed": (
            "I couldn't read the products right now. Upload a photo of your menu "
            "here, or add them at /producer/dashboard/edit#products."
        ),
        "add_products": "Take a photo of your menu or price list and upload it here. I'll show you the products to check before they're added.",
        "upload_photos": "You can upload photos of your business here. The first photo is the main one.",
        "send_for_review": "Verify your WhatsApp number and send your page for review here.",
        "failed": "Something went wrong on my side. Please try again in a moment.",
        "unclear": "I didn't understand the question. Could you rephrase it?",
        "heavy_limit": (
            "I've prepared all the suggestions I can for today. Continue "
            "tomorrow, or fill in the details at /producer/dashboard/edit."
        ),
        "offline": "The assistant isn't available right now. Please try again later.",
        "change_saved": "The change is saved.",
        "change_failed": "The change was not saved because of an error. You can press again in a moment.",
        "change_stale": (
            "The change was not saved: more than 15 minutes have passed or the "
            "page was updated in the meantime. Tell me again what to change and "
            "I'll prepare a new one."
        ),
    },
}
# Kept as names for the tests and callers that read them.
DRAFT_READY = LINES["he"]["draft_ready"]
DRAFT_NOTHING = LINES["he"]["draft_nothing"]
DRAFT_TOO_SHORT = LINES["he"]["draft_too_short"]
DRAFT_FAILED = LINES["he"]["draft_failed"]
FAILED_REPLY = LINES["he"]["failed"]


# A page fill or a product read is a second, larger model call (page_filler /
# menu_reader), so it has its own, tighter daily count per business on top of
# DAILY_CAP, which is sized for one fast answer.
HEAVY_DAILY = 20
HEAVY_NAMESPACE = "owner_chat_heavy"


def _heavy_allowed(business: str) -> bool:
    """Spend one fill / product read for this business today. Fail-open like
    ai_budget.allow: a broken counter must not switch the tool off."""
    try:
        item = parse_limit(f"{HEAVY_DAILY}/day")
        return bool(limiter._limiter.hit(item, HEAVY_NAMESPACE, business))
    except Exception as e:  # noqa: BLE001 — best-effort ceiling, logged
        logger.warning("owner chat heavy counter unavailable: %s", e)
        return True


# A change her button applied, kept a little longer than a confirm token
# lives (15 minutes), so a second press of the same button (a lost answer, a
# double tap) answers «saved» and not «not saved», for every tool, also the
# old ones that refuse a used token as stale. Per process, like the spent
# tokens in mcp_owner_page_writes (one worker, startup.py).
APPLIED_LIMIT = "1/30minutes"
APPLIED_NAMESPACE = "owner_chat_applied"


def _applied_key(
    producer_id: Any, tool: str, arguments: dict[str, Any], token: str
) -> str:
    """The whole button: a used token sent with other arguments is not it."""
    shown = json.dumps(arguments, sort_keys=True, ensure_ascii=False, default=str)
    digest = hashlib.sha256(f"{tool}\n{shown}\n{token}".encode()).hexdigest()
    return f"{producer_id}:{digest}"


def _button_was_applied(key: str) -> bool:
    """True when this very button was applied before. Fails closed to False:
    then the tool itself answers, as before this check."""
    try:
        return not limiter._limiter.test(
            parse_limit(APPLIED_LIMIT), APPLIED_NAMESPACE, key
        )
    except Exception as e:  # noqa: BLE001 — best-effort, logged
        logger.warning("owner chat applied store unavailable: %s", e)
        return False


def _mark_applied(key: str) -> None:
    try:
        limiter._limiter.hit(parse_limit(APPLIED_LIMIT), APPLIED_NAMESPACE, key)
    except Exception as e:  # noqa: BLE001 — best-effort, logged
        logger.warning("owner chat applied store unavailable: %s", e)


def _owner_chat_key(request: Request) -> str:
    key = getattr(request.state, "owner_chat_key", None)
    return key or get_real_client_ip(request)


def _owner_user(request: Request, user: User = Depends(require_producer)) -> User:
    # One daily bucket per business, whatever IP she writes from.
    request.state.owner_chat_key = f"owner_chat:{user.producer_id or user.id}"
    return user


def _messages(body: OwnerChatRequest) -> list[dict[str, Any]]:
    history = body.messages[-(site_chat.MAX_HISTORY_TURNS * 2) :]
    api_messages = [{"role": m.role, "content": m.content} for m in history]
    while api_messages and api_messages[0]["role"] != "user":
        api_messages.pop(0)
    if not api_messages:
        raise HTTPException(status_code=400, detail=EMPTY_DETAIL)
    return api_messages


def _draft_is_empty(draft: PageDraft) -> bool:
    return not any(
        value for value in draft.model_dump().values() if value not in (None, "")
    )


def _fill(
    text: str, categories: list[tuple[int, str]], lines: dict[str, str]
) -> OwnerChatResponse:
    if len(text) < TEXT_MIN:
        return OwnerChatResponse(reply=lines["draft_too_short"])
    draft = page_filler.read_page(text, categories)
    if draft is None:
        return OwnerChatResponse(reply=lines["draft_failed"])
    if _draft_is_empty(draft):
        return OwnerChatResponse(reply=lines["draft_nothing"])
    return OwnerChatResponse(reply=lines["draft_ready"], draft=draft)


def _read_products(text: str, lines: dict[str, str]) -> OwnerChatResponse:
    """Product rows from her words; nothing found → the menu upload instead."""
    rows = menu_reader.read_menu_text(text) if text else []
    if rows is None:
        return OwnerChatResponse(reply=lines["products_failed"], action="add_products")
    if not rows:
        return OwnerChatResponse(reply=lines["products_nothing"], action="add_products")
    return OwnerChatResponse(reply=lines["products_ready"], products=rows)


def _show(
    what: object, text: str, lines: dict[str, str], can_submit: bool
) -> OwnerChatResponse | None:
    if what not in owner_assistant.ACTIONS:
        return None
    if what == "send_for_review" and not can_submit:
        return None  # the card only exists for a draft
    action = cast(OwnerAction, what)
    return OwnerChatResponse(reply=text or lines[action], action=action)


def _owner_answer(
    response: Any,
    ctx: "_Ctx",
    api_messages: list[dict[str, Any]],
    lines: dict[str, str],
) -> OwnerChatResponse:
    """The model's text and tool calls → one answer. A fill or a product read
    replaces the text with its fixed line; a card keeps the model's line."""
    text = " ".join(b.text for b in response.content if b.type == "text").strip()
    text = ai_text.clean_for_reader(site_chat._strip_markdown(text))
    calls = {b.name: b.input for b in response.content if b.type == "tool_use"}
    out: OwnerChatResponse | None = None
    owner_words = owner_assistant.owner_text(api_messages)
    heavy = (
        owner_assistant.FILL_TOOL_NAME in calls
        or owner_assistant.PRODUCTS_TOOL_NAME in calls
    )
    if heavy and not _heavy_allowed(ctx.business):
        out = OwnerChatResponse(reply=lines["heavy_limit"])
    elif owner_assistant.FILL_TOOL_NAME in calls:
        out = _fill(owner_words, ctx.categories, lines)
    elif owner_assistant.PRODUCTS_TOOL_NAME in calls:
        out = _read_products(owner_words, lines)
    elif owner_assistant.SHOW_TOOL_NAME in calls:
        what = (calls[owner_assistant.SHOW_TOOL_NAME] or {}).get("what")
        out = _show(what, text, lines, ctx.can_submit)
    if out is None:
        out = OwnerChatResponse(reply=text or lines["unclear"])
    if owner_assistant.UNANSWERED_TOOL_NAME in calls:
        topic = (calls[owner_assistant.UNANSWERED_TOOL_NAME] or {}).get("topic")
        out.unanswered = topic if topic in ctx.topics else owner_assistant.OTHER_TOPIC
        logger.info("owner chat unanswered: topic=%s", out.unanswered)
    return out


class _Ctx:
    def __init__(
        self,
        facts_block: str,
        categories: list[tuple[int, str]],
        can_submit: bool,
        business: str = "",
    ) -> None:
        self.facts_block = facts_block
        self.business = business
        self.categories = categories
        self.can_submit = can_submit
        self.topics: list[str] = []


def _context(db: Session, user: User, section_path: str | None) -> _Ctx:
    """Read everything first, then give the connection back before any model
    call (database.py, the MEH-2886 pattern)."""
    try:
        producer = owner_assistant.load_owner_business(db, user)
        if producer is None:
            raise HTTPException(status_code=404, detail=NOT_FOUND_DETAIL)
        data = owner_assistant.business_facts(
            producer, owner_assistant.section_key(section_path)
        )
        rows = db.query(Category.id, Category.name).order_by(Category.id).all()
        categories = [(int(cid), str(name)) for cid, name in rows]
        # The send-for-review card also verifies the phone, so it is offered
        # to any draft; the server re-checks everything on submit.
        can_submit = data["status"] == "draft"
    finally:
        db.rollback()
    business = f"{user.producer_id or user.id}"
    return _Ctx(owner_assistant.fenced(data), categories, can_submit, business)


@router.post("/owner", response_model=OwnerChatResponse)
@limiter.limit("20/minute")
@limiter.limit("120/hour")
@limiter.limit(DAILY_CAP, key_func=_owner_chat_key)
def owner_chat(
    request: Request,
    body: OwnerChatRequest,
    user: User = Depends(_owner_user),
    db: Session = Depends(get_db),
) -> OwnerChatResponse:
    """Answer the owner inside her dashboard, or hand back a page draft."""
    api_messages = _messages(body)
    question = next(
        (m["content"] for m in reversed(api_messages) if m["role"] == "user"), ""
    )
    answer_lang = owner_assistant.answer_language(question, body.locale)
    lines = LINES[answer_lang]  # the fixed lines and cards follow her question too
    ctx = _context(db, user, body.section)
    client = site_chat._get_client()
    if client is None:
        return OwnerChatResponse(reply=lines["offline"])
    # Not the site chat's anonymous daily cap (chat.py): public traffic must not
    # switch the owners' assistant off. ai_budget is the global ceiling here.
    if not ai_budget.allow("fast"):
        return OwnerChatResponse(reply=lines["offline"])
    rescue_on = site_chat._rescue_knowledge() is not None
    ctx.topics = owner_assistant.topics(rescue_on)
    prompt = owner_assistant.system_prompt(
        rescue_on=rescue_on,
        site_knowledge=site_chat._base_system_prompt(db),
        locale=body.locale,
    )
    # MEH-2109: the owner MCP tools first (the cache mark is on the last of
    # them, so the long list is cached), then the assistant's own.
    tools = [
        *owner_assistant_tools.model_tools(),
        owner_assistant.FILL_TOOL,
        owner_assistant.PRODUCTS_TOOL,
        owner_assistant.SHOW_TOOL,
        owner_assistant.unanswered_tool(ctx.topics),
    ]
    turn_request = {
        **ai_fast_request_kwargs(),
        "max_tokens": MAX_OUTPUT_TOKENS,
        "system": [
            cached_text_block(prompt),
            {"type": "text", "text": ctx.facts_block},
            {
                "type": "text",
                "text": (
                    f"{owner_assistant.ANSWER_LANGUAGE[answer_lang]}\n"
                    f"{owner_assistant.LAST_LINE}"
                ),
            },
        ],
        "tools": tools,
    }
    try:
        response, change = owner_assistant_turn.run_turn(
            client,
            turn_request,
            db,
            user,
            api_messages,
            answer_lang=answer_lang,
            rescue_on=rescue_on,
        )
    except Exception as e:  # noqa: BLE001 — network/quota; the widget stays up
        logger.warning("owner chat completion failed: %s", e)
        return OwnerChatResponse(reply=lines["failed"])
    log_cache_usage("chat_owner", response)
    if getattr(response, "stop_reason", None) == "refusal":
        log_stopped("chat_owner", "refusal")
    if change is not None:
        text = " ".join(b.text for b in response.content if b.type == "text").strip()
        text = ai_text.clean_for_reader(site_chat._strip_markdown(text))
        if not text:
            # A button with no words above it says nothing she can check.
            return OwnerChatResponse(reply=lines["failed"])
        return OwnerChatResponse(
            reply=text,
            change=OwnerChange(
                tool=change.tool,
                arguments=change.arguments,
                confirm_token=change.confirm_token,
            ),
        )
    return _owner_answer(response, ctx, api_messages, lines)


@router.post("/owner/confirm", response_model=OwnerConfirmResponse)
@limiter.limit("20/minute")
@limiter.limit("120/hour")
def owner_chat_confirm(
    request: Request,
    body: OwnerConfirmRequest,
    user: User = Depends(_owner_user),
    db: Session = Depends(get_db),
) -> OwnerConfirmResponse:
    """Her button under a change the assistant prepared (MEH-2109): the tool
    runs again with confirm=true and the preview's token, and re-checks it all
    (the same rules as the dashboard's own routes)."""
    lines = LINES[body.locale]
    producer = owner_assistant.load_owner_business(db, user)
    if producer is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("business_not_found", NOT_FOUND_DETAIL),
        )
    # Pressed again after a lost answer: the first press saved it. «Not saved»
    # would have her ask again, and a second product, event or order would be
    # written. The tool is not run again: the same token is the same change.
    applied_key = _applied_key(
        producer.id, body.tool, body.arguments, body.confirm_token
    )
    if _button_was_applied(applied_key):
        logger.info("owner chat change pressed again: tool=%s", body.tool)
        return OwnerConfirmResponse(ok=True, reply=lines["change_saved"])
    ctx = owner_assistant_tools.dashboard_context(
        db, user, producer, on_saved=lambda: _mark_applied(applied_key)
    )
    payload, is_error = owner_assistant_tools.apply_change(
        ctx, body.tool, body.arguments, body.confirm_token
    )
    if is_error and payload.get("crashed"):
        logger.warning("owner chat change crashed: tool=%s", body.tool)
        return OwnerConfirmResponse(ok=False, reply=lines["change_failed"])
    already = payload.get("already_applied") is True
    if is_error or not (payload.get("applied") is True or already):
        # Two presses at once, or a second press while the first one's pings
        # ran: the first one saved it.
        if _button_was_applied(applied_key):
            return OwnerConfirmResponse(ok=True, reply=lines["change_saved"])
        # Never the tool's own text: it is written for a model, in English.
        logger.info("owner chat change refused: tool=%s", body.tool)
        return OwnerConfirmResponse(ok=False, reply=lines["change_stale"])
    _mark_applied(applied_key)
    logger.info("owner chat change applied: tool=%s", body.tool)
    return OwnerConfirmResponse(ok=True, reply=lines["change_saved"])
