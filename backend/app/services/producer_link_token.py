"""
Module:   producer_link_token
Purpose:  The signed, scoped link token an owner email carries (MEH-4568):
          the business id, an expiry and a scope, so a link made for one job
          cannot do another.
Touches:  nothing; signs with the app's JWT key (app.auth._jwt_key).
Does NOT: decide what a link may do — its caller checks the business and
          acts. page_freshness.py and weekly_owner_summary.py still carry
          their own copies of this shape (left as they are, no refactor-only
          change).
Related:  app/services/holiday_hours.py (first user).
History:  MEH-4568 (creation, 11/12/2026)
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwt import JWTClaimsRegistry

from app.auth import _jwt_key
from app.config import settings


def make_producer_token(
    producer_id: UUID, scope: str, ttl: timedelta, now: datetime | None = None
) -> str:
    now = now or datetime.now(timezone.utc)
    payload = {
        "producer_id": str(producer_id),
        "iat": int(now.timestamp()),
        "exp": now + ttl,
        "scope": scope,
    }
    token: str = jose_jwt.encode({"alg": settings.algorithm}, payload, _jwt_key())
    return token


def read_producer_token(token: str, scope: str) -> UUID | None:
    """The business id, or None on ANY failure (signature, expiry, missing
    `exp`, other scope, malformed id). Never raises."""
    try:
        token_obj = jose_jwt.decode(token, _jwt_key(), algorithms=[settings.algorithm])
        JWTClaimsRegistry(exp={"essential": True}).validate(token_obj.claims)
    except (JoseError, ValueError):
        return None
    claims: Any = token_obj.claims
    if claims.get("scope") != scope:
        return None
    try:
        return UUID(str(claims.get("producer_id")))
    except (TypeError, ValueError):
        return None
