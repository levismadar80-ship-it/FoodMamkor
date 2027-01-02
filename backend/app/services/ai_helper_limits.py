# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   ai_helper_limits
Purpose:  The daily limit and its per-business key, for every AI help route of the owner.
Does NOT: hold a route; routers/product_describe.py does.
Related:  backend/app/routers/product_describe.py.
History:  Moved out of routers/product_describe.py, unchanged, because other files use it too (MEH-4467).
"""

from fastapi import Depends, Request

from app.auth import require_producer
from app.models import User
from app.rate_limit import get_real_client_ip

# Per-business daily cap: the key is the business, so a second device or a
# second IP does not reset it. Set by the dependency below, which FastAPI
# resolves before slowapi's wrapper reads the key.
DAILY_CAP = "30/day"


def _business_key(request: Request) -> str:
    key = getattr(request.state, "ai_key", None)
    return key or get_real_client_ip(request)


def _mark_owner(request: Request, user: User = Depends(require_producer)) -> User:
    # producer_id is set for every owner require_producer admits; the user id
    # is the fallback so a missing link can never share one bucket.
    request.state.ai_key = f"describe:{user.producer_id or user.id}"
    return user
