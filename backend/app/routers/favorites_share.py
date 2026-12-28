# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   favorites_share
Purpose:  MEH-4783 — share the businesses one saved: make the link, read it
          back, stop it (signed in, own link only), and the list the link
          opens (public, by the token).
Touches:  favorite_share_links; reads favorites.
Does NOT: show whose list it is, or their saved events, experiences and
          recipes. Does NOT tell a stopped link from one that never existed,
          or from a blocked account: all are the same 404.
Related:  services/favorites_list.py, frontend app/[locale]/favorites/shared,
          routers/product_order_feed.py (the same make / stop shape)
History:  MEH-4783 (creation, 23/12/2026)
"""

import re
import secrets
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import get_current_user
from app.database import get_db
from app.models import User
from app.models.favorite_share import FavoriteShareLink
from app.rate_limit import limiter
from app.schemas.favorites_share import FavoritesShareOut, SharedFavoritesOut
from app.services.favorites_list import favorites_with_cards

router = APIRouter(tags=["favorites"])

_ME = "/users/me/favorites-share"
TOKEN_BYTES = 16  # 22 characters in the link, 128 random bits
TOKEN_SHAPE = re.compile(r"[\w-]{22}", re.ASCII)
SHARE_NOT_FOUND = api_error_detail(
    "favorites_share_not_found", "הקישור לרשימה כבר לא פעיל"
)


def _token_of(db: Session, user: User) -> str | None:
    row = db.get(FavoriteShareLink, user.id)
    return str(row.token) if row else None


@router.get(_ME, response_model=FavoritesShareOut)
@limiter.limit("60/minute")
def get_share(
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    response.headers["Cache-Control"] = "no-store"
    return {"token": _token_of(db, user)}


@router.post(_ME, response_model=FavoritesShareOut)
# per_method: the limiter keys by path (see product_order_feed.create_feed).
@limiter.limit("20/hour", per_method=True)
def start_share(
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    """The user's link. A live one is returned as it is, so a link already
    sent keeps working. Two taps at once end with one row."""
    db.execute(
        insert(FavoriteShareLink)
        .values(user_id=user.id, token=secrets.token_urlsafe(TOKEN_BYTES))
        .on_conflict_do_nothing(index_elements=["user_id"])
    )
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {"token": _token_of(db, user)}


@router.delete(_ME, status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/hour", per_method=True)
def stop_share(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    db.query(FavoriteShareLink).filter(FavoriteShareLink.user_id == user.id).delete(
        synchronize_session=False
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/shared-favorites/{token}", response_model=SharedFavoritesOut)
# Counted per link (the limiter keys by path). Our own page reads it from
# Vercel's servers, so everyone who opens one link shares an address: a link
# sent to a big group must not run out.
@limiter.limit("300/minute")
def get_shared_favorites(
    request: Request,
    response: Response,
    token: str,
    db: Session = Depends(get_db),
) -> Any:
    """The list behind a link. No login: the token is the key."""
    owner_id = (
        db.query(FavoriteShareLink.user_id)
        .join(User, User.id == FavoriteShareLink.user_id)
        .filter(FavoriteShareLink.token == token, User.is_blocked.is_not(True))
        .scalar()
        if TOKEN_SHAPE.fullmatch(token)
        else None
    )
    if owner_id is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=SHARE_NOT_FOUND
        )
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Robots-Tag"] = "noindex"
    rows = favorites_with_cards(db, owner_id, newest_first=True)
    return {"businesses": [row.producer for row in rows]}
