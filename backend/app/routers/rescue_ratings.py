"""
Module:   rescue_ratings
Purpose:  The business reads how its bags were rated, summed (MEH-4467).
Touches:  rescue_reviews (read).
Does NOT: name a buyer, or take a rating (POST /rescue/orders/{id}/review).
          Outside rescue.py because that file is over the size ratchet.
Related:  backend/app/services/rescue_reads.py business_bag_ratings,
          frontend/components/dashboard/RescueRatings.jsx.
History:  MEH-4467 (creation).
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.database import get_db
from app.models.models import User
from app.rate_limit import limiter
from app.schemas.rescue import RescueRatingsOut
from app.services.rescue_reads import business_bag_ratings, require_rescue_enabled

router = APIRouter(tags=["rescue"])


@router.get(
    "/producers/me/rescue/ratings",
    response_model=RescueRatingsOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def list_my_bag_ratings(
    request: Request,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> RescueRatingsOut | dict[str, Any]:
    """MEH-4467: how buyers rated this business's bags. Sums only; no buyer."""
    if not current_user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("no_linked_business", "אין בית עסק מקושר"),
        )
    return business_bag_ratings(db, producer_id=current_user.producer_id)
