"""
Module:   oauth_connections
Purpose:  The AI apps connected to a person's account, for her settings page,
          and disconnecting one there (deletes the grant, so its tokens stop
          on the next call, the same end as POST /oauth/revoke). A grant
          the token check already refuses is left out of the list.
Touches:  oauth_grants (read; delete one row), producers (read: the name).
Does NOT: issue, refresh or check tokens (services/oauth_server.py).
Related:  routers/oauth.py (GET/DELETE /oauth/connections) ·
          services/oauth_server.py revoke (RFC 7009, by token)
History:  MEH-2109 (08/12: Sapir — a customer can disconnect on Mehamakor,
          not only inside the app).
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ColumnElement, func, or_
from sqlalchemy.orm import Session

from app.models import Producer, User
from app.models.oauth import OAuthGrant
from app.schemas.oauth import ConnectionOut

# A grant that oauth_server already refuses (signed out everywhere, password
# changed, no longer the owner, customer server switched off) is not shown:
# her security screen must not call it connected (rule-5a review, 08/12).
from app.services.oauth_server import _grant_problem


def _live(user_id: Any) -> list[ColumnElement[bool]]:
    # A row with no token yet is an approved code never exchanged: not a
    # connection (the retention purge removes it).
    return [
        OAuthGrant.user_id == user_id,
        or_(
            OAuthGrant.access_token_hash.isnot(None),
            OAuthGrant.refresh_token_hash.isnot(None),
        ),
    ]


def list_for_user(db: Session, user: User) -> list[ConnectionOut]:
    rows = (
        db.query(OAuthGrant, Producer.name)
        .outerjoin(Producer, Producer.id == OAuthGrant.producer_id)
        .filter(*_live(user.id))
        .order_by(func.coalesce(OAuthGrant.last_used_at, OAuthGrant.created_at).desc())
        .all()
    )
    return [
        ConnectionOut(
            id=grant.id,
            app_name=grant.client_name,
            audience=grant.audience,
            business_name=name,
            created_at=grant.created_at,
            last_used_at=grant.last_used_at,
        )
        for grant, name in rows
        if _grant_problem(db, grant) is None
    ]


def revoke_for_user(db: Session, user: User, grant_id: uuid.UUID) -> bool:
    """Delete her own connection. False when it is not hers (or not there),
    so the route answers 404 without telling which."""
    query = db.query(OAuthGrant).filter(OAuthGrant.id == grant_id)
    # security.md IDOR rule: her own row, or an admin's override.
    if user.role != "admin":
        query = query.filter(*_live(user.id))
    grant = query.first()
    if grant is None:
        return False
    db.delete(grant)
    db.commit()
    return True
