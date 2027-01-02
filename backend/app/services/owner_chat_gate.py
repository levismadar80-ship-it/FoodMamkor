# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   owner_chat_gate
Purpose:  Who may use the owner's chat, and the daily cap of its heavy requests.
Does NOT: hold a route; routers/chat_owner.py does.
Related:  backend/app/routers/chat_owner.py.
History:  Moved out of routers/chat_owner.py, unchanged, because other files use it too (MEH-4467).
"""

import logging

from app.auth import require_producer
from app.models import User
from app.rate_limit import limiter
from fastapi import Depends, Request
from limits import parse as parse_limit

logger = logging.getLogger(__name__)


# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md.
NOT_FOUND_DETAIL = "בית העסק לא נמצא"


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


def _owner_user(request: Request, user: User = Depends(require_producer)) -> User:
    # One daily bucket per business, whatever IP she writes from.
    request.state.owner_chat_key = f"owner_chat:{user.producer_id or user.id}"
    return user
